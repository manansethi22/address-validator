# Address Validator

A Node.js application that validates addresses using the USPS API and OpenAI's GPT for intelligent fuzzy matching to determine address equivalence.

## Features

- **USPS Address Validation**: Validates addresses against the official USPS Address API
- **Intelligent Fuzzy Matching**: Uses GPT-4 mini to handle abbreviations and format variations
- **Batch Processing**: Processes multiple addresses from an input JSON file
- **Token Tracking**: Monitors and reports OpenAI API token usage
- **Flexible Configuration**: Customizable input/output paths via environment variables

## Prerequisites

- Node.js 18+
- npm or yarn
- USPS API Bearer Token
- OpenAI API Key

## Installation

1. Clone or download this project
2. Install dependencies:

   ```bash
   npm install
   ```

3. Create a `.env` file in the project root with your API credentials:
   ```env
   USPS_BEARER_TOKEN=your_usps_api_token_here
   OPENAI_API_KEY=your_openai_api_key_here
   INPUT_FILE=input/addresses.json
   OUTPUT_FILE=output/validated_addresses.json
   ```

## Configuration

Environment variables:

- **USPS_BEARER_TOKEN** (required): Your USPS API authentication token
- **OPENAI_API_KEY** (required): Your OpenAI API key
- **INPUT_FILE** (optional): Path to input addresses JSON file. Defaults to `input/addresses.json`
- **OUTPUT_FILE** (optional): Path to output validated addresses JSON file. Defaults to `output/validated_addresses.json`

## Usage

Run the validator:

```bash
npm start
```

or

```bash
npm run validate
```

## Input Format

Create an `input/addresses.json` file with an array of address objects:

```json
[
  {
    "address1": "1600 Pennsylvania Avenue NW",
    "address2": "",
    "city": "Washington",
    "state.iso_code": "DC",
    "postcode": "20500"
  },
  {
    "address1": "123 Main St",
    "address2": "Apt 4B",
    "city": "New York",
    "state.iso_code": "NY",
    "postcode": "10001"
  }
]
```

### Field Descriptions

- **address1**: Primary street address (required)
- **address2**: Secondary address info like apartment or suite number (optional)
- **city**: City name (required)
- **state.iso_code**: 2-letter state code (required)
- **postcode**: ZIP code, with optional ZIP+4 format (required)

## Output Format

The application generates `output/validated_addresses.json` with validation results:

```json
[
  {
    "original": { ...input address... },
    "uspsResult": { ...USPS validation response... },
    "match": "Yes",
    "reason": null,
    "status": "validated"
  },
  {
    "original": { ...input address... },
    "uspsResult": null,
    "match": "No",
    "reason": "ZIP code mismatch",
    "status": "failed"
  }
]
```

## How It Works

1. **Input Processing**: Reads addresses from the input JSON file
2. **USPS Lookup**: Queries each address against the USPS Address API
3. **Fuzzy Matching**: For successful USPS results, uses GPT to intelligently compare the original address with the USPS-validated address
4. **Abbreviation Handling**: GPT considers common abbreviations (Ave=Avenue, St=Street, etc.) and format variations
5. **Output Generation**: Writes validation results to the output JSON file with detailed matching information
6. **Token Reporting**: Displays total OpenAI tokens used for the batch

## Token Usage

The application tracks and reports OpenAI API token usage:

- Prompt tokens
- Completion tokens
- Total tokens

This helps monitor costs and API usage.

## License

MIT
