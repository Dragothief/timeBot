// Save a file so a crash can't leave it half-written.
// Everything goes into a temp file first, then the temp file is renamed over
// the real one. The rename swaps the whole file in one step, so the real file
// is always either the complete old version or the complete new version.
const fs = require('fs');

function writeFileAtomic(filePath, contents) {
  const tempPath = `${filePath}.tmp`;
  const fd = fs.openSync(tempPath, 'w');
  try {
    fs.writeFileSync(fd, contents);
    // Push the data to the actual disk before the rename (matters for power cuts).
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tempPath, filePath);
}

module.exports = { writeFileAtomic };
