
const net = require("net");
const crypto = require("crypto");
const fs = require("fs");
const { decodeValue } = require("./bencode");

// ==========================================
// PEER INFORMATION
// ==========================================

const peerIP = "185.125.190.59";
const peerPort = 6938;

// ==========================================
// LOAD UBUNTU TORRENT METADATA
// ==========================================

const torrentBuffer = fs.readFileSync(
  "./torrents/ubuntu.torrent"
);

const decodedTorrent = decodeValue(torrentBuffer);
const torrentData = decodedTorrent.value;

const pieceLength = torrentData.info["piece length"];
const totalPieces = torrentData.info.pieces.length / 20;
const totalFileSize = torrentData.info.length;

console.log("========== TORRENT METADATA ==========");
console.log("File Name:", torrentData.info.name.toString("utf8"));
console.log("File Size:", totalFileSize, "bytes");
console.log("Piece Length:", pieceLength, "bytes");
console.log("Total Pieces:", totalPieces);
console.log("======================================");

// ==========================================
// PIECE DOWNLOAD STATE
// ==========================================

let downloadingPieceIndex = null;
let pieceBuffer = null;
let receivedBlocks = 0;
let nextBlockOffset = 0;

const blockSize = 16384;

// ==========================================
// TCP BUFFER AND HANDSHAKE STATE
// ==========================================

let incomingBuffer = Buffer.alloc(0);
let handshakeReceived = false;

// ==========================================
// UBUNTU TORRENT INFO HASH
// ==========================================

const infoHash = Buffer.from(
  "5b1e0d988fc7a0c9e99bd852071681a59974b39f",
  "hex"
);

// ==========================================
// GENERATE PEER ID
// ==========================================

const peerId = Buffer.concat([
  Buffer.from("-MC0001-", "utf8"),
  crypto.randomBytes(12)
]);

// ==========================================
// CREATE BITTORRENT HANDSHAKE
// ==========================================

function createHandshake(infoHash, peerId) {
  const handshake = Buffer.alloc(68);

  // Protocol Name Length
  handshake.writeUInt8(19, 0);

  // Protocol Name
  handshake.write("BitTorrent protocol", 1, "ascii");

  // Reserved Bytes
  Buffer.alloc(8).copy(handshake, 20);

  // Info Hash
  infoHash.copy(handshake, 28);

  // Peer ID
  peerId.copy(handshake, 48);

  return handshake;
}

const handshake = createHandshake(infoHash, peerId);

console.log("========== BITTORRENT HANDSHAKE ==========");
console.log("Protocol: BitTorrent protocol");
console.log("Info Hash:", infoHash.toString("hex"));
console.log("Peer ID:", peerId.toString("hex"));
console.log("Handshake Length:", handshake.length, "bytes");
console.log("Handshake (hex):", handshake.toString("hex"));
console.log("==========================================");

// ==========================================
// CONNECT TO PEER
// ==========================================

console.log("========== TCP PEER CONNECTION ==========");
console.log("Connecting to:", `${peerIP}:${peerPort}`);

const socket = net.createConnection(
  {
    host: peerIP,
    port: peerPort
  },
  () => {
    console.log("TCP Connection Successful!");
    console.log("Connected to:", `${peerIP}:${peerPort}`);

    // Send Handshake
    socket.write(handshake, (error) => {
      if (error) {
        console.error("Handshake Send Failed:", error.message);
        socket.destroy();
        return;
      }

      console.log("Handshake Sent Successfully!");
      console.log("Sent Bytes:", handshake.length);
    });
  }
);

// ==========================================
// RECEIVE PEER DATA
// ==========================================

socket.on("data", (chunk) => {

  // Add received data to buffer
  incomingBuffer = Buffer.concat([
    incomingBuffer,
    chunk
  ]);

  // ==========================================
  // STEP 1: RECEIVE PEER HANDSHAKE
  // ==========================================

  if (!handshakeReceived) {

    // Wait for complete 68-byte handshake
    if (incomingBuffer.length < 68) {
      return;
    }

    const response = incomingBuffer.subarray(0, 68);

    const protocolLength = response.readUInt8(0);

    const protocol = response
      .subarray(1, 20)
      .toString("ascii");

    const responseInfoHash = response.subarray(28, 48);
    const responsePeerId = response.subarray(48, 68);

    console.log("========== PEER HANDSHAKE RESPONSE ==========");
    console.log("Protocol Length:", protocolLength);
    console.log("Protocol:", protocol);
    console.log("Info Hash:", responseInfoHash.toString("hex"));
    console.log("Peer ID:", responsePeerId.toString("hex"));

    // Validate Protocol
    if (
      protocolLength !== 19 ||
      protocol !== "BitTorrent protocol"
    ) {
      console.error("Invalid Peer Handshake!");
      socket.destroy();
      return;
    }

    // Validate Info Hash
    if (!responseInfoHash.equals(infoHash)) {
      console.error("Peer Info Hash Mismatch!");
      socket.destroy();
      return;
    }

    handshakeReceived = true;

    // Remove Handshake Bytes
    incomingBuffer = incomingBuffer.subarray(68);

    console.log("Peer Handshake Verified Successfully!");
    console.log("=============================================");

    // ==========================================
    // STEP 2: SEND INTERESTED MESSAGE
    // ==========================================

    const interestedMessage = Buffer.alloc(5);

    // Message Length
    interestedMessage.writeUInt32BE(1, 0);

    // Message ID: 2 = Interested
    interestedMessage.writeUInt8(2, 4);

    socket.write(interestedMessage, (error) => {
      if (error) {
        console.error("Interested Message Failed:", error.message);
        return;
      }

      console.log("Interested Message Sent Successfully!");
      console.log("Message Length:", interestedMessage.length, "bytes");
      console.log("Message (hex):", interestedMessage.toString("hex"));
    });
  }

  // ==========================================
  // STEP 3: RECEIVE PEER MESSAGES
  // ==========================================

  while (handshakeReceived && incomingBuffer.length >= 4) {

    // Read Message Length
    const messageLength = incomingBuffer.readUInt32BE(0);

    // Handle Keep-Alive Message
    if (messageLength === 0) {
      console.log("Peer Message: Keep-Alive");

      incomingBuffer = incomingBuffer.subarray(4);
      continue;
    }

    // Wait for Complete Message
    if (incomingBuffer.length < 4 + messageLength) {
      break;
    }

    // Read Message ID
    const messageId = incomingBuffer.readUInt8(4);

    // Read Message Payload
    const payload = incomingBuffer.subarray(
      5,
      4 + messageLength
    );

    // Remove Current Message from Buffer
    // IMPORTANT: Do this before processing the message.
    incomingBuffer = incomingBuffer.subarray(
      4 + messageLength
    );

    // ==========================================
    // STEP 4: DECODE PIECE MESSAGE
    // ==========================================

    if (messageId === 7) {

      if (payload.length < 9) {
        console.error("Invalid Piece Message!");
        socket.destroy();
        return;
      }

      const receivedPieceIndex = payload.readUInt32BE(0);
      const beginOffset = payload.readUInt32BE(4);

      const blockData = payload.subarray(8);

      // Validate Received Block
      if (
        receivedPieceIndex !== downloadingPieceIndex ||
        pieceBuffer === null ||
        blockData.length === 0 ||
        beginOffset !== nextBlockOffset ||
        beginOffset + blockData.length > pieceBuffer.length
      ) {
        console.error("Unexpected Piece Block!");
        socket.destroy();
        return;
      }

      // Store Block Data
      blockData.copy(pieceBuffer, beginOffset);

      receivedBlocks++;
      nextBlockOffset += blockData.length;

      console.log("========== BLOCK DATA STORED ==========");
      console.log("Piece Index:", receivedPieceIndex);
      console.log("Begin Offset:", beginOffset);
      console.log("Block Size:", blockData.length);
      console.log("Received Blocks:", receivedBlocks);
      console.log("Total Piece Size:", pieceBuffer.length);
      console.log("========================================");

      // Request Next Block
      if (nextBlockOffset < pieceBuffer.length) {

        const nextBlockSize = Math.min(
          blockSize,
          pieceBuffer.length - nextBlockOffset
        );

        const requestMessage = Buffer.alloc(17);

        requestMessage.writeUInt32BE(13, 0);
        requestMessage.writeUInt8(6, 4);
        requestMessage.writeUInt32BE(downloadingPieceIndex, 5);
        requestMessage.writeUInt32BE(nextBlockOffset, 9);
        requestMessage.writeUInt32BE(nextBlockSize, 13);

        socket.write(requestMessage);

        console.log("Next Block Request Sent!");
        console.log("Next Begin Offset:", nextBlockOffset);
        console.log("Next Block Size:", nextBlockSize);

      } else {

        // ==========================================
        // VERIFY PIECE SHA-1 HASH
        // ==========================================

        const actualHash = crypto
          .createHash("sha1")
          .update(pieceBuffer)
          .digest("hex");

        // Extract Expected SHA-1 Hash
        const hashStart = downloadingPieceIndex * 20;

        const expectedHash = torrentData.info.pieces
          .subarray(hashStart, hashStart + 20)
          .toString("hex");

        console.log("========== PIECE HASH VERIFICATION ==========");
        console.log("Piece Index:", downloadingPieceIndex);
        console.log("Actual SHA-1 Hash:", actualHash);
        console.log("Expected SHA-1 Hash:", expectedHash);

        if (actualHash === expectedHash) {
          console.log("Verification: SUCCESS!");
          console.log("Piece Data is VALID!");
          // Save Verified Piece to Disk
const pieceFilePath = `./downloads/piece-${downloadingPieceIndex}.bin`;

fs.writeFileSync(pieceFilePath, pieceBuffer);

console.log("Piece Saved Successfully!");
console.log("Saved Location:", pieceFilePath);
console.log("Saved Size:", pieceBuffer.length, "bytes");


        } else {
          console.log("Verification: FAILED!");
          console.log("Piece Data is CORRUPTED!");
        }

        console.log("==============================================");
      }
    }

    // ==========================================
    // STEP 5: DECODE HAVE MESSAGE
    // ==========================================

    if (messageId === 4) {

      if (payload.length !== 4) {
        console.error("Invalid Have Message!");
        socket.destroy();
        return;
      }

      const pieceIndex = payload.readUInt32BE(0);

      console.log("========== HAVE MESSAGE INFORMATION ==========");
      console.log("Available Piece Index:", pieceIndex);

      // Validate Piece Index
      if (pieceIndex >= totalPieces) {
        console.log("Piece Index Validation: Invalid");
        console.log("===============================================");
        continue;
      }

      console.log("Piece Index Validation: Valid");

      // Select Only One Piece
      if (downloadingPieceIndex !== null) {
        console.log("Another Piece Is Already Selected.");
        console.log("Ignoring This Have Message.");
        console.log("===============================================");
        continue;
      }

      downloadingPieceIndex = pieceIndex;

      const currentPieceSize = Math.min(
        pieceLength,
        totalFileSize - (pieceIndex * pieceLength)
      );

      pieceBuffer = Buffer.alloc(currentPieceSize);
      receivedBlocks = 0;
      nextBlockOffset = 0;

      console.log("========== PIECE DOWNLOAD INITIALIZED ==========");
      console.log("Selected Piece:", downloadingPieceIndex);
      console.log("Piece Buffer Size:", pieceBuffer.length, "bytes");
      console.log(
        "Expected Blocks:",
        Math.ceil(pieceBuffer.length / blockSize)
      );
      console.log("=================================================");

      // Extract Expected SHA-1 Hash
      const hashStart = pieceIndex * 20;

      const expectedPieceHash = torrentData.info.pieces.subarray(
        hashStart,
        hashStart + 20
      );

      console.log(
        "Expected Piece SHA-1:",
        expectedPieceHash.toString("hex")
      );

      // ==========================================
      // REQUEST FIRST BLOCK
      // ==========================================

      const firstBlockSize = Math.min(
        blockSize,
        pieceBuffer.length
      );

      const requestMessage = Buffer.alloc(17);

      requestMessage.writeUInt32BE(13, 0);
      requestMessage.writeUInt8(6, 4);
      requestMessage.writeUInt32BE(downloadingPieceIndex, 5);
      requestMessage.writeUInt32BE(0, 9);
      requestMessage.writeUInt32BE(firstBlockSize, 13);

      socket.write(requestMessage);

      console.log("========== FIRST BLOCK REQUEST SENT ==========");
      console.log("Piece Index:", downloadingPieceIndex);
      console.log("Begin Offset: 0");
      console.log("Block Length:", firstBlockSize);
      console.log("===============================================");
    }

    // ==========================================
    // STEP 6: IDENTIFY PEER MESSAGE
    // ==========================================

    const messageNames = {
      0: "Choke",
      1: "Unchoke",
      2: "Interested",
      3: "Not Interested",
      4: "Have",
      5: "Bitfield",
      6: "Request",
      7: "Piece",
      8: "Cancel",
      9: "Port"
    };

    console.log("========== PEER MESSAGE ==========");
    console.log("Message ID:", messageId);
    console.log("Message Name:", messageNames[messageId] || "Unknown");
    console.log("Payload Length:", payload.length);
    console.log("Payload (hex):", payload.toString("hex"));
    console.log("==================================");
  }
});

// ==========================================
// HANDLE CONNECTION ERRORS
// ==========================================

socket.on("error", (error) => {
  console.error("TCP Connection Failed:", error.message);
});

// ==========================================
// HANDLE CONNECTION CLOSED
// ==========================================

socket.on("close", () => {
  console.log("TCP Connection Closed!");
});

// ==========================================
// CONNECTION TIMEOUT
// ==========================================

socket.setTimeout(30000);

socket.on("timeout", () => {
  console.log("TCP Connection Timeout!");
  socket.destroy();
});
