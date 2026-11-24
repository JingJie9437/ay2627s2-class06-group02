const {
  validateProfilePhoto,
  MAX_PHOTO_BYTES,
} = require('../../src/validators/profilePhoto.validator');
const { createPhotoPng } = require('../helpers/profilePhoto.fixture');

test('accepts a structurally valid PNG with bounded dimensions', () => {
  expect(validateProfilePhoto(createPhotoPng(), 'image/png')).toBeNull();
});
test.each([
  [Buffer.from('<svg></svg>'), 'image/svg+xml'],
  [Buffer.from('<html>not an image</html>'), 'image/png'],
  [createPhotoPng(), 'image/jpeg'],
  [Buffer.alloc(0), 'image/png'],
  [null, 'image/png'],
])('refuses unsupported or falsely labelled image data', (data, mime) => {
  expect(validateProfilePhoto(data, mime)).toBeTruthy();
});
test('refuses an upload beyond the storage limit', () => {
  expect(validateProfilePhoto(Buffer.alloc(MAX_PHOTO_BYTES + 1), 'image/png')).toContain('512 KB');
});
test('refuses oversized image dimensions', () => {
  const data = createPhotoPng();
  data.writeUInt32BE(50000, 16);
  expect(validateProfilePhoto(data, 'image/png')).toContain('2048');
});
test('refuses truncated PNG data and invalid chunk lengths', () => {
  const data = createPhotoPng();
  expect(validateProfilePhoto(data.subarray(0, data.length - 1), 'image/png')).toBeTruthy();
  data.writeUInt32BE(0x7fffffff, 33);
  expect(validateProfilePhoto(data, 'image/png')).toBeTruthy();
});
test.each(['ffd8ffffffffffffffffffd9', 'ffd8ffe00000ffd9', 'ffd8ffc00008ffd9'])(
  'malformed JPEG headers fail without throwing',
  (hex) => {
    expect(validateProfilePhoto(Buffer.from(hex, 'hex'), 'image/jpeg')).toBeTruthy();
  },
);
