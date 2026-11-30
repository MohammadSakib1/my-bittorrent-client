
const fs = require("fs");
const crypto = require("crypto");
const { decodeValue } = require("./bencode");
const { announce } = require("./httpsTracker");

// Step 1: Load Ubuntu Torrent
const torrent = fs.readFileSync("./torrents/ubuntu.torrent");

// Step 2: Decode Torrent
const decoded = decodeValue(torrent);
const torrentData = decoded.value;

// Step 3: Extract Original Info Dictionary Bytes
let position = 1;
let infoStart = -1;
let infoEnd = -1;

while (position < torrent.length && torrent[position] !== 101) {
  const keyResult = decodeValue(torrent, position);
  const key = keyResult.value.toString("utf8");

  position = keyResult.nextPosition;

  const valueResult = decodeValue(torrent, position);

  if (key === "info") {
    infoStart = position;
    infoEnd = valueResult.nextPosition;
    break;
  }

  position = valueResult.nextPosition;
}

if (infoStart === -1) {
  throw new Error("Info dictionary not found");
}

// Step 4: Generate Info Hash
const rawInfo = torrent.subarray(infoStart, infoEnd);

const infoHash = crypto
  .createHash("sha1")
  .update(rawInfo)
  .digest();

// Step 5: Generate Peer ID
const peerId = Buffer.concat([
  Buffer.from("-MC0001-", "utf8"),
  crypto.randomBytes(12)
]);

// Step 6: Display Torrent Information
console.log("========== UBUNTU TORRENT ==========");
console.log("Name:", torrentData.info.name.toString("utf8"));
console.log("Info Hash:", infoHash.toString("hex"));
console.log("Peer ID:", peerId.toString("hex"));
console.log("====================================");

// Step 7: Contact Ubuntu HTTPS Tracker
announce({
  trackerUrl: torrentData.announce.toString("utf8"),
  infoHash,
  peerId,
  port: 6881,
  uploaded: 0,
  downloaded: 0,
  left: torrentData.info.length
})

.then((result) => {
  console.log("HTTPS Tracker Test Completed!");
  console.log("Received Peers:", result.peers.length);

  console.log("========== PEER LIST ==========");

  result.peers.forEach((peer, index) => {
    console.log(
      `Peer ${index + 1}: ${peer.ip}:${peer.port}`
    );
  });

  console.log("================================");
})


  .catch((error) => {
    console.error("Test Failed:", error.message);
  });
