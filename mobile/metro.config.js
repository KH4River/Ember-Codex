const path = require('path');
const { getDefaultConfig, mergeConfig } = require('@react-native/metro-config');

// shared/ sits beside this folder and is imported by relative path.
const config = {
  watchFolders: [path.resolve(__dirname, '..')],
  resolver: {
    nodeModulesPaths: [path.resolve(__dirname, 'node_modules')],
  },
};

module.exports = mergeConfig(getDefaultConfig(__dirname), config);
