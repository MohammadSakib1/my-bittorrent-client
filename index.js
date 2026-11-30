
const fs = require("fs");
const crypto = require("crypto");
const { decodeValue } = require("./bencode");
const dgram = require("dgram");
const dns = require("dns");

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

// Step 6: Generate Peer ID
const peerId = Buffer.concat([
  Buffer.from("-MC0001-", "utf8"),
  crypto.randomBytes(12)
]);

// Step 7: Create UDP Tracker Connect Request
const transactionId = crypto.randomBytes(4).readUInt32BE(0);

const connectRequest = Buffer.alloc(16);

// Protocol ID (64-bit)
connectRequest.writeBigUInt64BE(0x41727101980n, 0);

// Action: 0 = Connect
connectRequest.writeUInt32BE(0, 8);

// Transaction ID
connectRequest.writeUInt32BE(transactionId, 12);

// Display Connect Request
console.log("========== UDP CONNECT REQUEST ==========");
console.log("Protocol ID:", "0x41727101980");
console.log("Action:", connectRequest.readUInt32BE(8));
console.log("Transaction ID:", transactionId);
console.log("Packet (hex):", connectRequest.toString("hex"));
console.log("Packet Length:", connectRequest.length, "bytes");
console.log("==========================================");

// Step 8: Create UDP Socket
const socket = dgram.createSocket("udp4");

let socketClosed = false;

function closeSocket() {
  if (!socketClosed) {
    socketClosed = true;
    socket.close();
  }
}

socket.on("error", (error) => {
  console.error("UDP Socket Error:", error.message);
  closeSocket();
});

console.log("UDP Socket Created Successfully!");

// Step 9: Extract Tracker URL
const trackerUrl = "udp://open.demonii.com:1337/announce";

const tracker = new URL(trackerUrl);
const trackerHost = tracker.hostname;
const trackerPort = Number(tracker.port);

console.log("========== TRACKER INFORMATION ==========");
console.log("Tracker URL:", trackerUrl);
console.log("Tracker Host:", trackerHost);
console.log("Tracker Port:", trackerPort);
console.log("=========================================");

// Step 10: DNS Resolution
dns.lookup(trackerHost, { family: 4 }, (error, address, family) => {
  if (error) {
    console.error("DNS Lookup Failed:", error.message);
    closeSocket();
    return;
  }

  const trackerIP = address;

  console.log("========== DNS INFORMATION ==========");
  console.log("Tracker Host:", trackerHost);
  console.log("Tracker IP:", trackerIP);
  console.log("IP Version:", family);
  console.log("=====================================");

  // Step 11: Prepare Connect Response Timeout
  const connectTimeout = setTimeout(() => {
    console.error("Tracker Connect Timeout: No response received.");
    closeSocket();
  }, 10000);

  // Step 12: Listen for Connect Response
  socket.once("message", (msg, rinfo) => {
    clearTimeout(connectTimeout);

    console.log("========== TRACKER CONNECT RESPONSE ==========");
    console.log("Response From:", rinfo.address);
    console.log("Response Size:", msg.length, "bytes");

    if (msg.length < 8) {
      console.error("Invalid Connect Response: Packet too short");
      closeSocket();
      return;
    }

    const action = msg.readUInt32BE(0);
    const responseTransactionId = msg.readUInt32BE(4);

    if (responseTransactionId !== transactionId) {
      console.error("Connect Transaction ID Mismatch!");
      closeSocket();
      return;
    }

    if (action === 3) {
      console.error("Tracker Error:", msg.subarray(8).toString());
      closeSocket();
      return;
    }

    if (action !== 0 || msg.length < 16) {
      console.error("Invalid Connect Response!");
      closeSocket();
      return;
    }

    // Step 13: Extract Connection ID
    const connectionId = msg.readBigUInt64BE(8);

    console.log("Action:", action);
    console.log("Transaction ID:", responseTransactionId);
    console.log("Connection ID:", "0x" + connectionId.toString(16));
    console.log("Connection ID Length: 8 bytes");
    console.log("==============================================");

    // Step 14: Create Announce Request Transaction ID
    const announceTransactionId =
      crypto.randomBytes(4).readUInt32BE(0);

    // Step 15: Create Announce Request Buffer
    const announceRequest = Buffer.alloc(98);

    // Connection ID (8 bytes)
    announceRequest.writeBigUInt64BE(connectionId, 0);

    // Action: 1 = Announce
    announceRequest.writeUInt32BE(1, 8);

    // Transaction ID
    announceRequest.writeUInt32BE(announceTransactionId, 12);

    // Info Hash (20 bytes)
    announceRequest.write(infoHash, 16, "hex");

    // Peer ID (20 bytes)
    peerId.copy(announceRequest, 36);

    // Downloaded (8 bytes)
    announceRequest.writeBigUInt64BE(0n, 56);

    // Left (8 bytes)
    announceRequest.writeBigUInt64BE(
      BigInt(torrentData.info.length),
      64
    );

    // Uploaded (8 bytes)
    announceRequest.writeBigUInt64BE(0n, 72);

    // Event: 1 = Started
    announceRequest.writeUInt32BE(1, 80);

    // IP Address: 0 = Tracker determines IP
    announceRequest.writeUInt32BE(0, 84);

    // Key (4 bytes)
    const key = crypto.randomBytes(4).readUInt32BE(0);
    announceRequest.writeUInt32BE(key, 88);

    // Num Want: -1 = As many peers as possible
    announceRequest.writeInt32BE(-1, 92);

    // Port: 6881
    announceRequest.writeUInt16BE(6881, 96);

    // Step 16: Display Announce Request
    console.log("========== UDP ANNOUNCE REQUEST ==========");
    console.log("Action:", announceRequest.readUInt32BE(8));
    console.log("Transaction ID:", announceTransactionId);
    console.log(
      "Info Hash:",
      announceRequest.subarray(16, 36).toString("hex")
    );
    console.log(
      "Peer ID:",
      announceRequest.subarray(36, 56).toString("hex")
    );
    console.log(
      "Downloaded:",
      announceRequest.readBigUInt64BE(56).toString()
    );
    console.log(
      "Left:",
      announceRequest.readBigUInt64BE(64).toString()
    );
    console.log(
      "Uploaded:",
      announceRequest.readBigUInt64BE(72).toString()
    );
    console.log("Event:", announceRequest.readUInt32BE(80));
    console.log("IP Address:", announceRequest.readUInt32BE(84));
    console.log("Key:", announceRequest.readUInt32BE(88));
    console.log("Num Want:", announceRequest.readInt32BE(92));
    console.log("Port:", announceRequest.readUInt16BE(96));
    console.log("Packet Length:", announceRequest.length, "bytes");
    console.log("==========================================");

    // Step 17: Prepare Announce Response Timeout
    const announceTimeout = setTimeout(() => {
      console.error("Announce Timeout: No response received.");
      closeSocket();
    }, 15000);

    // Step 18: Listen for Announce Response
    socket.once("message", (announceMsg, announceRinfo) => {
      clearTimeout(announceTimeout);

      console.log("========== TRACKER ANNOUNCE RESPONSE ==========");
      console.log("Response From:", announceRinfo.address);
      console.log("Response Size:", announceMsg.length, "bytes");

      if (announceMsg.length < 8) {
        console.error("Invalid Announce Response: Packet too short");
        closeSocket();
        return;
      }

      const announceAction = announceMsg.readUInt32BE(0);
      const announceResponseTransactionId =
        announceMsg.readUInt32BE(4);

      if (announceResponseTransactionId !== announceTransactionId) {
        console.error("Announce Transaction ID Mismatch!");
        closeSocket();
        return;
      }

      if (announceAction === 3) {
        console.error(
          "Tracker Announce Error:",
          announceMsg.subarray(8).toString()
        );
        closeSocket();
        return;
      }

      if (announceAction !== 1 || announceMsg.length < 20) {
        console.error("Invalid Announce Response!");
        closeSocket();
        return;
      }

      // Step 19: Extract Announce Response Information
      const interval = announceMsg.readUInt32BE(8);
      const leechers = announceMsg.readUInt32BE(12);
      const seeders = announceMsg.readUInt32BE(16);

      console.log("Action:", announceAction);
      console.log("Transaction ID:", announceResponseTransactionId);
      console.log("Interval:", interval, "seconds");
      console.log("Leechers:", leechers);
      console.log("Seeders:", seeders);

      // Step 20: Extract Compact Peer List
      const peersData = announceMsg.subarray(20);

      if (peersData.length % 6 !== 0) {
        console.error("Invalid Compact Peer List!");
        closeSocket();
        return;
      }

      const peers = [];

      for (let i = 0; i < peersData.length; i += 6) {
        const ip = [
          peersData[i],
          peersData[i + 1],
          peersData[i + 2],
          peersData[i + 3]
        ].join(".");

        const port = peersData.readUInt16BE(i + 4);

        peers.push({ ip, port });
      }

      console.log("Peer Count:", peers.length);
      console.log("========== PEER LIST ==========");

      peers.forEach((peer, index) => {
        console.log(
          `Peer ${index + 1}: ${peer.ip}:${peer.port}`
        );
      });

      console.log("==============================================");

      closeSocket();
    });

    // Step 21: Send Announce Request
    socket.send(announceRequest, trackerPort, trackerIP, (sendError) => {
      if (sendError) {
        clearTimeout(announceTimeout);
        console.error("UDP Announce Send Failed:", sendError.message);
        closeSocket();
        return;
      }

      console.log("UDP Announce Request Sent Successfully!");
    });
  });

  // Step 22: Send Connect Request
  socket.send(connectRequest, trackerPort, trackerIP, (sendError) => {
    if (sendError) {
      clearTimeout(connectTimeout);
      console.error("UDP Connect Send Failed:", sendError.message);
      closeSocket();
      return;
    }

    console.log("UDP Connect Request Sent Successfully!");
  });
});

// Step 23: Display Info Hash and Peer ID
console.log("========== INFO HASH INFORMATION ==========");
console.log("File Name:", torrentData.info.name.toString("utf8"));
console.log("Info Dictionary Size:", rawInfo.length, "bytes");
console.log("Info Hash:", infoHash);
console.log("Info Hash Length:", infoHash.length, "characters");
console.log("============================================");

console.log("Peer ID (hex):", peerId.toString("hex"));
console.log("Peer ID Length:", peerId.length, "bytes");
