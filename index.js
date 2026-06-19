import dotenv from "dotenv";
import axios from "axios";
import OpenAI from "openai";
import fs from "fs";
import path from "path";

dotenv.config();

// ─── Config ───────────────────────────────────────────────────────────────────
const USPS_TOKEN = process.env.USPS_BEARER_TOKEN;
const OPENAI_KEY = process.env.OPENAI_API_KEY;
const INPUT_FILE = process.env.INPUT_FILE || "input/addresses.json";
const OUTPUT_FILE = process.env.OUTPUT_FILE || "output/validated_addresses.json";
const GPT_MODEL = "gpt-4o-mini";

if (!USPS_TOKEN) throw new Error("Missing USPS_BEARER_TOKEN in .env");
if (!OPENAI_KEY) throw new Error("Missing OPENAI_API_KEY in .env");

const openai = new OpenAI({ apiKey: OPENAI_KEY });

// Token counter
const tokenUsage = { prompt: 0, completion: 0, total: 0 };

// ─── USPS lookup ──────────────────────────────────────────────────────────────
async function lookupUSPS(record) {
    // Only append address2 if it's non-empty and different from address1
    const addr2 = record.address2 && record.address2.trim() && record.address2.trim() !== record.address1.trim()
        ? ` ${record.address2.trim()}`
        : "";

    const params = new URLSearchParams({
        streetAddress: record.address1.trim() + addr2,
        city: record.city,
        state: record["state.iso_code"],
        ZIPCode: record.postcode.split('-')[0],  // strip ZIP+4 (e.g. 33029-3070 -> 33029)
    });

    const url = `https://apis.usps.com/addresses/v3/address?${params.toString()}`;
    console.log(`  -> GET ${url}`);

    const response = await axios.get(url, {
        headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${USPS_TOKEN}`,
        },
        validateStatus: () => true,
    });

    if (response.status !== 200) {
        console.warn(`  x USPS returned ${response.status}:`, response.data?.error || response.statusText);
        return null;
    }

    return response.data;
}

// ─── GPT address-match ────────────────────────────────────────────────────────
async function matchWithGPT(original, uspsAddress) {
    // Combine address1 + address2 for original (skip generic placeholder text)
    const origStreet = [original.address1, original.address2]
        .filter((s) => s && s.trim() && !/apt.*suite.*bldg/i.test(s))
        .join(" ");

    // USPS PO Box case: streetAddress="PO BOX 386", secondaryAddress="739 CHESTNUT ST"
    // Combine both so GPT sees the full picture
    const uspsStreet = [uspsAddress.streetAddress, uspsAddress.secondaryAddress]
        .filter(Boolean)
        .join(" ");

    const prompt =
        `Do these refer to the same address? Consider abbreviations (Ave=Avenue, N=North, St=Street, Dr=Drive, Blvd=Boulevard, etc) and PO Box vs street equivalence.\n` +
        `A: "${origStreet}", ${original.city}, ${original["state.iso_code"]} ${original.postcode}\n` +
        `B: "${uspsStreet}", ${uspsAddress.city}, ${uspsAddress.state} ${uspsAddress.ZIPCode}\n` +
        `Reply ONLY with JSON. No markdown, no code fences, no extra text.\n` +
        `If same: {"same":"Yes"}\n` +
        `If not same: {"same":"No","reason":"brief reason e.g. street number differs, city mismatch, ZIP mismatch"}`;

    const completion = await openai.chat.completions.create({
        model: GPT_MODEL,
        temperature: 0,
        max_tokens: 60,
        messages: [{ role: "user", content: prompt }],
    });

    if (completion.usage) {
        tokenUsage.prompt += completion.usage.prompt_tokens;
        tokenUsage.completion += completion.usage.completion_tokens;
        tokenUsage.total += completion.usage.total_tokens;
    }

    const raw = completion.choices[0].message.content.trim();

    try {
        // Strip markdown code fences if GPT wraps response in ```json ... ```
        const cleaned = raw
            .replace(/^```json\s*/i, "")
            .replace(/^```\s*/i, "")
            .replace(/```\s*$/i, "")
            .trim();
        return JSON.parse(cleaned);
    } catch {
        // Last resort: regex scrape individual fields from malformed response
        const sameMatch = raw.match(/"same"\s*:\s*"(Yes|No)"/i);
        const reasonMatch = raw.match(/"reason"\s*:\s*"([^"]+)"/i);
        return {
            same: sameMatch ? sameMatch[1] : (/\byes\b/i.test(raw) ? "Yes" : "No"),
            reason: reasonMatch ? reasonMatch[1] : "could not parse GPT response",
        };
    }
}

// ─── Main ─────────────────────────────────────────────────────────────────────
async function main() {
    const rawData = fs.readFileSync(INPUT_FILE, "utf-8");
    const addresses = JSON.parse(rawData);
    console.log(`\nLoaded ${addresses.length} addresses from ${INPUT_FILE}\n`);

    const results = [];

    for (let i = 0; i < addresses.length; i++) {
        const record = addresses[i];
        console.log(`\n[${i + 1}/${addresses.length}] id_address=${record.id_address}`);
        console.log(`  Input: "${record.address1}", ${record.city}, ${record["state.iso_code"]} ${record.postcode}`);

        // 1. Call USPS
        const uspsResponse = await lookupUSPS(record);

        // 2. GPT comparison (skip if USPS failed)
        let address_same = "Error";
        let usps_address = null;
        let mismatch_reason = null;

        if (uspsResponse) {
            usps_address = uspsResponse.address;
            console.log(`  -> GPT comparing...`);
            const result = await matchWithGPT(record, uspsResponse.address);
            address_same = result.same;
            mismatch_reason = result.reason || null;
            console.log(`  Same: ${result.same}${result.reason ? ` (${result.reason})` : ""}`);
        }

        // 3. Flatten usps_address fields (prefixed with "usps_") instead of nested object
        const uspsFlat = usps_address ? {
            usps_streetAddress: usps_address.streetAddress || "",
            usps_streetAddressAbbreviation: usps_address.streetAddressAbbreviation || "",
            usps_secondaryAddress: usps_address.secondaryAddress || "",
            usps_city: usps_address.city || "",
            usps_cityAbbreviation: usps_address.cityAbbreviation || "",
            usps_state: usps_address.state || "",
            usps_ZIPCode: usps_address.ZIPCode || "",
            usps_ZIPPlus4: usps_address.ZIPPlus4 || "",
            usps_urbanization: usps_address.urbanization || "",
        } : {
            usps_streetAddress: "",
            usps_streetAddressAbbreviation: "",
            usps_secondaryAddress: "",
            usps_city: "",
            usps_cityAbbreviation: "",
            usps_state: "",
            usps_ZIPCode: "",
            usps_ZIPPlus4: "",
            usps_urbanization: "",
        };

        // 4. Build output in exact required column order
        const enriched = {
            id_address: record.id_address,
            address1: record.address1,
            address2: record.address2,
            postcode: record.postcode,
            city: record.city,
            id_state: record.id_state,
            "state.id_state": record["state.id_state"],
            "state.id_country": record["state.id_country"],
            "state.id_zone": record["state.id_zone"],
            "state.name": record["state.name"],
            "state.iso_code": record["state.iso_code"],
            "state.tax_behavior": record["state.tax_behavior"],
            "state.active": record["state.active"],
            ...uspsFlat,
            address_same,
            mismatch_reason,
        };

        results.push(enriched);

        await new Promise((r) => setTimeout(r, 300));
    }

    fs.mkdirSync(path.dirname(OUTPUT_FILE), { recursive: true });
    fs.writeFileSync(OUTPUT_FILE, JSON.stringify(results, null, 2), "utf-8");

    const yes = results.filter((r) => r.address_same === "Yes").length;
    const no = results.filter((r) => r.address_same === "No").length;
    const error = results.filter((r) => r.address_same === "Error").length;

    console.log("\n---------------------------------");
    console.log(`Done! Results -> ${OUTPUT_FILE}`);
    console.log(`  Match    : ${yes}`);
    console.log(`  No match : ${no}`);
    console.log(`  Errors   : ${error}`);

    // Print mismatch reasons summary
    const mismatches = results.filter((r) => r.address_same === "No");
    if (mismatches.length > 0) {
        console.log("\nMismatch Reasons:");
        mismatches.forEach((r) => {
            console.log(`  [${r.id_address}] ${r.mismatch_reason}`);
        });
    }

    console.log("\nGPT Token Usage:");
    console.log(`  Prompt tokens     : ${tokenUsage.prompt}`);
    console.log(`  Completion tokens : ${tokenUsage.completion}`);
    console.log(`  Total tokens      : ${tokenUsage.total}`);
    console.log("---------------------------------\n");
}

main().catch((err) => {
    console.error("\nFatal error:", err.message);
    process.exit(1);
});