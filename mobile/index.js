import 'react-native-get-random-values';
import { AppRegistry } from 'react-native';
import App from './App';
import { name as appName } from './app.json';
import { installRandomUUID } from './src/platform/randomUUID';

installRandomUUID(globalThis.crypto);
AppRegistry.registerComponent(appName, () => App);
