
const https = require("https");
const crypto = require("crypto");
const { decodeValue } = require("./bencode");


function encodeBinary(buffer) {
  let encoded = "";

  for (const byte of buffer) {
    encoded += "%" + byte.toString(16).padStart(2, "0");
  }

  return encoded;
}


function createAnnounceParams({
  infoHash,
  peerId,
  port,
  uploaded,
  downloaded,
  left
}) {
  const params =
    `?info_hash=${encodeBinary(infoHash)}` +
    `&peer_id=${encodeBinary(peerId)}` +
    `&port=${port}` +
    `&uploaded=${uploaded}` +
    `&downloaded=${downloaded}` +
    `&left=${left}` +
    `&compact=1` +
    `&event=started`;

  return params;
}


function sendHttpsRequest(trackerUrl, params) {
  return new Promise((resolve, reject) => {
    const requestUrl = new URL(trackerUrl);

    // Attach Announce Parameters
    requestUrl.search = params;

    console.log("========== HTTPS TRACKER REQUEST ==========");
    console.log("Tracker URL:", requestUrl.origin + requestUrl.pathname);
    console.log("Request Method: GET");
    console.log("===========================================");

    const request = https.get(requestUrl, (response) => {
      const chunks = [];

      response.on("data", (chunk) => {
        chunks.push(chunk);
      });

      response.on("end", () => {
        const responseData = Buffer.concat(chunks);

        if (response.statusCode !== 200) {
          reject(
            new Error(`Tracker HTTP Error: ${response.statusCode}`)
          );
          return;
        }

        console.log("Tracker Response Received!");
        console.log("HTTP Status:", response.statusCode);
        console.log("Response Size:", responseData.length, "bytes");

        resolve(responseData);
      });
    });

    request.on("error", (error) => {
      reject(error);
    });

    request.setTimeout(15000, () => {
      request.destroy(new Error("HTTPS Tracker Timeout"));
    });
  });
}

function parseTrackerResponse(responseData) {
  const decoded = decodeValue(responseData);
  const trackerData = decoded.value;

  // Check for Tracker Error
  if (trackerData["failure reason"]) {
    throw new Error(
      trackerData["failure reason"].toString("utf8")
    );
  }

  const interval = trackerData.interval;
  const seeders = trackerData.complete;
  const leechers = trackerData.incomplete;

  // Extract Compact Peer List
  const peersData = trackerData.peers;

  if (!Buffer.isBuffer(peersData)) {
    throw new Error("Invalid Tracker Peer List");
  }

  if (peersData.length % 6 !== 0) {
    throw new Error("Invalid Compact Peer List Length");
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

  return {
    interval,
    seeders,
    leechers,
    peers
  };
}


async function announce({
  trackerUrl,
  infoHash,
  peerId,
  port,
  uploaded = 0,
  downloaded = 0,
  left
}) {
  try {
    // Step 1: Create Announce Parameters
    const params = createAnnounceParams({
      infoHash,
      peerId,
      port,
      uploaded,
      downloaded,
      left
    });

    // Step 2: Send HTTPS Request
    const responseData = await sendHttpsRequest(
      trackerUrl,
      params
    );

    // Step 3: Parse Tracker Response
    const result = parseTrackerResponse(responseData);

    console.log("========== TRACKER INFORMATION ==========");
    console.log("Interval:", result.interval, "seconds");
    console.log("Seeders:", result.seeders);
    console.log("Leechers:", result.leechers);
    console.log("Peer Count:", result.peers.length);
    console.log("=========================================");

    return result;

  } catch (error) {
    console.error("HTTPS Tracker Error:", error.message);
    throw error;
  }
}
module.exports = {
  announce
};