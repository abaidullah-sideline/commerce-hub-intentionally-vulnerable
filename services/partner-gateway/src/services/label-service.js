import path from 'node:path';
import { HttpError } from '../middleware/errors.js';
import { printerStatus, printFile } from '../lib/print.js';

const PRINTER_NAME = /^[A-Za-z0-9_-]{1,32}$/;

export class LabelService {
  constructor({ labelsDir, carrier }) {
    this.labelsDir = labelsDir;
    this.carrier = carrier;
  }

  async printLabel(orderId, { printer, copies = 1 }) {
    const file = path.join(this.labelsDir, `${orderId}.pdf`);
    await this.carrier.downloadLabel(orderId, file);
    printFile(file, printer, Math.min(Math.max(Math.trunc(copies) || 1, 1), 10));
    return { file: path.basename(file) };
  }

  status(printer) {
    if (!PRINTER_NAME.test(String(printer))) throw new HttpError(400, 'invalid printer name', 'VALIDATION');
    return printerStatus(printer);
  }
}
