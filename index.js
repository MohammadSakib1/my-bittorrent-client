
const fs = require("fs");
const crypto = require("crypto");
const { decodeValue } = require("./bencode");

// Step 1: Load Torrent File
const torrent = fs.readFileSync("./torrents/puppy.torrent");

// Step 2: Decode Torrent File
const decoded = decodeValue(torrent);
const torrentData = decoded.value;

// Step 3: Find the Original Info Dictionary Bytes
let position = 1;
let infoStart = -1;
let infoEnd = -1;

while (position < torrent.length && torrent[position] !== 101) {
  const keyResult = decodeValue(torrent, position);
  const key = keyResult.value.toString("utf8");

  position = keyResult.nextPosition;

  const valueStart = position;
  const valueResult = decodeValue(torrent, valueStart);

  if (key === "info") {
    infoStart = valueStart;
    infoEnd = valueResult.nextPosition;
    break;
  }

  position = valueResult.nextPosition;
}

if (infoStart === -1) {
  throw new Error("Invalid Torrent: Info dictionary not found");
}

// Step 4: Extract Original Bencoded Info Bytes
const rawInfo = torrent.subarray(infoStart, infoEnd);

// Step 5: Generate SHA-1 Info Hash
const infoHash = crypto
  .createHash("sha1")
  .update(rawInfo)
  .digest("hex");

// Step 6: Display Results
console.log("========== INFO HASH INFORMATION ==========");

console.log("File Name:", torrentData.info.name.toString("utf8"));
console.log("Info Dictionary Size:", rawInfo.length, "bytes");
console.log("Info Hash:", infoHash);
console.log("Info Hash Length:", infoHash.length, "characters");

console.log("============================================");
