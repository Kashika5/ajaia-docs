const fs = require('node:fs');
const path = require('node:path');
const { createApp } = require('./app');

const dataDir = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
fs.mkdirSync(dataDir, { recursive: true });

const app = createApp({ dbFile: path.join(dataDir, 'ajaia-docs.sqlite') });
const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`Ajaia Docs running on http://localhost:${port}`));
