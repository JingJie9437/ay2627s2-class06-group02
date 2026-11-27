'use strict';

const MAX_PHOTO_BYTES = 512 * 1024;

function imageDimensions(data, type) {
  if (type === 'image/png') {
    if (
      data.length < 45 ||
      !data.subarray(0, 8).equals(Buffer.from('89504e470d0a1a0a', 'hex')) ||
      data.readUInt32BE(8) !== 13 ||
      data.toString('ascii', 12, 16) !== 'IHDR'
    )
      return null;
    let offset = 8;
    let hasPixels = false;
    while (offset + 12 <= data.length) {
      const length = data.readUInt32BE(offset);
      if (length > data.length - offset - 12) return null;
      const chunk = data.toString('ascii', offset + 4, offset + 8);
      if (chunk === 'IDAT' && length > 0) hasPixels = true;
      if (chunk === 'IEND') {
        if (length || offset + 12 !== data.length || !hasPixels) return null;
        return { width: data.readUInt32BE(16), height: data.readUInt32BE(20) };
      }
      offset += length + 12;
    }
    return null;
  }
  if (
    type !== 'image/jpeg' ||
    data.length < 12 ||
    data.readUInt16BE(0) !== 0xffd8 ||
    data.readUInt16BE(data.length - 2) !== 0xffd9
  )
    return null;
  let offset = 2;
  while (offset + 4 < data.length) {
    if (data[offset++] !== 0xff) return null;
    while (data[offset] === 0xff) offset++;
    const marker = data[offset++];
    if (marker === 0xda || marker === 0xd9) return null;
    const length = data.readUInt16BE(offset);
    if (length < 2 || offset + length > data.length) return null;
    if (
      [0xc0, 0xc1, 0xc2, 0xc3, 0xc5, 0xc6, 0xc7, 0xc9, 0xca, 0xcb, 0xcd, 0xce, 0xcf].includes(
        marker,
      )
    ) {
      if (length < 8) return null;
      return { width: data.readUInt16BE(offset + 5), height: data.readUInt16BE(offset + 3) };
    }
    offset += length;
  }
  return null;
}

function validateProfilePhoto(data, contentType) {
  if (!['image/jpeg', 'image/png'].includes(contentType)) return 'Choose a JPG or PNG image.';
  if (!Buffer.isBuffer(data) || !data.length) return 'Choose an image to upload.';
  if (data.length > MAX_PHOTO_BYTES) return 'The prepared photo must be no larger than 512 KB.';
  const dimensions = imageDimensions(data, contentType);
  if (
    !dimensions ||
    dimensions.width < 1 ||
    dimensions.height < 1 ||
    dimensions.width > 2048 ||
    dimensions.height > 2048 ||
    dimensions.width * dimensions.height > 4000000
  ) {
    return 'Choose a valid JPG or PNG image up to 2048 pixels wide and high.';
  }
  return null;
}

module.exports = { validateProfilePhoto, MAX_PHOTO_BYTES };
