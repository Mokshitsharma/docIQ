/**
 * Downloads CUAD v1 (510 contracts labelled by lawyers, CC BY 4.0, The Atticus Project) from the
 * official GitHub repository at a fixed commit and checks its SHA-256. The data is not committed.
 *
 *   node eval/cuad/download.js        # → eval/cuad/data/CUADv1.json (about 40 MB)
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import JSZip from 'jszip';
import { DATA_PATH } from './cuad.js';

const REPO = 'https://github.com/TheAtticusProject/cuad';
const COMMIT = '67faa0e6023b04fcaae6cc09497ab00e5d63a2a2';
const SHA256 = 'ed0b77d85bdf4014d7495800e8e4a70565b48ee6f8a2e5dca9cf8655dbf10eae'; // CUADv1.json

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

if (fs.existsSync(DATA_PATH) && sha(fs.readFileSync(DATA_PATH)) === SHA256) {
  console.log(`already downloaded: ${DATA_PATH}`);
} else {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'cuad-'));
  try {
    const git = (...args) => execFileSync('git', ['-C', tmp, ...args], { stdio: ['ignore', 'ignore', 'inherit'] });
    git('init', '-q');
    git('fetch', '-q', '--depth', '1', REPO, COMMIT);
    git('checkout', '-q', 'FETCH_HEAD', '--', 'data.zip');
    const zip = await JSZip.loadAsync(fs.readFileSync(path.join(tmp, 'data.zip')));
    const json = await zip.file('CUADv1.json').async('nodebuffer');
    if (sha(json) !== SHA256) throw new Error(`SHA-256 of CUADv1.json is ${sha(json)}, expected ${SHA256}`);
    fs.mkdirSync(path.dirname(DATA_PATH), { recursive: true });
    fs.writeFileSync(DATA_PATH, json);
    console.log(`wrote ${DATA_PATH} (SHA-256 checked)`);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}
