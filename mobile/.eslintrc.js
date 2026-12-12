module.exports = {
  root: true,
  extends: '@react-native',
  env: { es2020: true },
  // uuidV4 sets version bits, and one spec discards a promise on purpose.
  rules: { 'no-bitwise': 'off', 'no-void': 'off' },
};
