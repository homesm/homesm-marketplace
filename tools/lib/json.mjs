/** Reads JSON text strictly: UTF-8 without a byte order mark. */
export const parseJson = (buffer) => {
  if (buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf) {
    throw new Error('starts with a byte order mark');
  }
  return JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(buffer));
};
