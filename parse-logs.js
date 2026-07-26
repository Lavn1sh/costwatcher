const fs = require('fs');
const readline = require('readline');

async function run() {
  const fileStream = fs.createReadStream('C:\\Users\\lavni\\.gemini\\antigravity-ide\\brain\\acd7cc97-0f43-4733-a0e7-166a2278bb07\\.system_generated\\logs\\transcript.jsonl');
  const rl = readline.createInterface({ input: fileStream, crlfDelay: Infinity });

  for await (const line of rl) {
    const entry = JSON.parse(line);
    if (entry.type === 'USER_INPUT') {
      console.log('FIRST USER INPUT:');
      console.log(entry.content);
      break;
    }
  }
}
run();
