import ansiRegex from 'ansi-regex';
import { createInterface } from 'node:readline';

const pattern = ansiRegex();
const lines = createInterface({ input: process.stdin });
for await (const line of lines) process.stdout.write(`${line.replace(pattern, '')}\n`);
