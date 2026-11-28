
function decodeString(buffer, start = 0) {
  const colonIndex = buffer.indexOf(58, start);

  if (colonIndex === -1) {
    throw new Error("Invalid Bencode: Missing colon");
  }

  const lengthText = buffer.subarray(start, colonIndex).toString();

  if (!/^(0|[1-9]\d*)$/.test(lengthText)) {
    throw new Error("Invalid Bencode: Invalid string length");
  }

  const length = Number(lengthText);

  if (!Number.isSafeInteger(length)) {
    throw new Error("Invalid Bencode: String length too large");
  }

  const stringStart = colonIndex + 1;
  const stringEnd = stringStart + length;

  if (stringEnd > buffer.length) {
    throw new Error("Invalid Bencode: String is incomplete");
  }

  return buffer.subarray(stringStart, stringEnd);
}


function decodeInteger(buffer, start = 0) {
  if (buffer[start] !== 105) {
    throw new Error("Invalid Bencode: Expected integer start");
  }

  const endIndex = buffer.indexOf(101, start);

  if (endIndex === -1) {
    throw new Error("Invalid Bencode: Missing integer end");
  }

  const valueText = buffer.subarray(start + 1, endIndex).toString();

  if (!/^(0|-[1-9]\d*|[1-9]\d*)$/.test(valueText)) {
    throw new Error("Invalid Bencode: Invalid integer value");
  }

  const value = Number(valueText);

  if (!Number.isSafeInteger(value)) {
    throw new Error("Invalid Bencode: Integer too large");
  }

  return value;
}


function decodeList(buffer, start = 0) {
  if (buffer[start] !== 108) {
    throw new Error("Invalid Bencode: Expected list start");
  }

  const result = [];
  let position = start + 1;

  while (position < buffer.length && buffer[position] !== 101) {
    if (buffer[position] === 105) {
      const value = decodeInteger(buffer, position);
      result.push(value);

      const endIndex = buffer.indexOf(101, position);
      position = endIndex + 1;

    } else {
      const value = decodeString(buffer, position);
      result.push(value.toString());

      const colonIndex = buffer.indexOf(58, position);
      const length = Number(
        buffer.subarray(position, colonIndex).toString()
      );

      position = colonIndex + 1 + length;
    }
  }

  if (position >= buffer.length) {
    throw new Error("Invalid Bencode: Missing list end");
  }

  return result;
}


function decodeDictionary(buffer, start = 0) {
  if (buffer[start] !== 100) {
    throw new Error("Invalid Bencode: Expected dictionary start");
  }

  const result = {};
  let position = start + 1;

  while (position < buffer.length && buffer[position] !== 101) {
    const keyBuffer = decodeString(buffer, position);

    const colonIndex = buffer.indexOf(58, position);
    const keyLength = Number(
      buffer.subarray(position, colonIndex).toString()
    );

    const key = keyBuffer.toString();

    position = colonIndex + 1 + keyLength;

    if (buffer[position] === 105) {
      const value = decodeInteger(buffer, position);
      result[key] = value;

      const endIndex = buffer.indexOf(101, position);
      position = endIndex + 1;

    } else {
      const value = decodeString(buffer, position);
      result[key] = value.toString();

      const valueColonIndex = buffer.indexOf(58, position);
      const valueLength = Number(
        buffer.subarray(position, valueColonIndex).toString()
      );

      position = valueColonIndex + 1 + valueLength;
    }
  }

  if (position >= buffer.length) {
    throw new Error("Invalid Bencode: Missing dictionary end");
  }

  return result;
}


// Recursive Bencode Decoder
function decodeValue(buffer, start = 0) {
  const marker = buffer[start];

  // 1. String
  if (marker >= 48 && marker <= 57) {
    const colonIndex = buffer.indexOf(58, start);

    if (colonIndex === -1) {
      throw new Error("Invalid Bencode: Missing colon");
    }

    const lengthText = buffer
      .subarray(start, colonIndex)
      .toString();

    if (!/^(0|[1-9]\d*)$/.test(lengthText)) {
      throw new Error("Invalid Bencode: Invalid string length");
    }

    const length = Number(lengthText);

    if (!Number.isSafeInteger(length)) {
      throw new Error("Invalid Bencode: String length too large");
    }

    const valueStart = colonIndex + 1;
    const nextPosition = valueStart + length;

    if (nextPosition > buffer.length) {
      throw new Error("Invalid Bencode: Incomplete string");
    }

    return {
      value: buffer.subarray(valueStart, nextPosition),
      nextPosition
    };
  }

  // 2. Integer
  if (marker === 105) {
    const endIndex = buffer.indexOf(101, start);

    if (endIndex === -1) {
      throw new Error("Invalid Bencode: Missing integer end");
    }

    const numberText = buffer
      .subarray(start + 1, endIndex)
      .toString();

    if (!/^(0|-[1-9]\d*|[1-9]\d*)$/.test(numberText)) {
      throw new Error("Invalid Bencode: Invalid integer");
    }

    const value = Number(numberText);

    if (!Number.isSafeInteger(value)) {
      throw new Error("Invalid Bencode: Integer too large");
    }

    return {
      value,
      nextPosition: endIndex + 1
    };
  }

  // 3. List
  if (marker === 108) {
    const result = [];
    let position = start + 1;

    while (position < buffer.length && buffer[position] !== 101) {
      const decoded = decodeValue(buffer, position);

      result.push(decoded.value);
      position = decoded.nextPosition;
    }

    if (position >= buffer.length) {
      throw new Error("Invalid Bencode: Missing list end");
    }

    return {
      value: result,
      nextPosition: position + 1
    };
  }

  // 4. Dictionary
  if (marker === 100) {
    const result = {};
    let position = start + 1;

    while (position < buffer.length && buffer[position] !== 101) {
      const keyResult = decodeValue(buffer, position);

      if (!Buffer.isBuffer(keyResult.value)) {
        throw new Error("Invalid Bencode: Dictionary key must be a string");
      }

      const key = keyResult.value.toString("utf8");

      position = keyResult.nextPosition;

      const valueResult = decodeValue(buffer, position);

      Object.defineProperty(result, key, {
        value: valueResult.value,
        writable: true,
        enumerable: true,
        configurable: true
      });

      position = valueResult.nextPosition;
    }

    if (position >= buffer.length) {
      throw new Error("Invalid Bencode: Missing dictionary end");
    }

    return {
      value: result,
      nextPosition: position + 1
    };
  }

  throw new Error("Invalid Bencode: Unknown data type");
}


// Export all decoder functions
module.exports = {
  decodeString,
  decodeInteger,
  decodeList,
  decodeDictionary,
  decodeValue
};
