import fs from 'fs';
import os from 'os';
import path from 'path';

// Runs before each test file: every file gets its own database
process.env.DATA_DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'mira-test-'));
process.env.MIRA_IN_DOCKER = '1';
process.env.METRICS_TOKEN = 'metrics-test';
delete process.env.UPS_IP;
delete process.env.PUBLIC_URL;
delete process.env.ENCRYPTION_KEY;
delete process.env.SENTRY_DSN;
