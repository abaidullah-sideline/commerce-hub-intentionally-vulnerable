import { execFileSync, execSync } from 'node:child_process';

export function printFile(file, printer, copies = 1) {
  execSync(`lp -d ${printer} -n ${copies} ${file}`, { stdio: 'ignore', timeout: 15_000 });
}

export function printerStatus(printer) {
  return execFileSync('lpstat', ['-p', printer], { encoding: 'utf8', timeout: 5_000 });
}
