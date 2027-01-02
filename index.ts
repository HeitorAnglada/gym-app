import 'expo-router/entry';

import { AppRegistry } from 'react-native';

import type { LiveAction } from './src/db/aoVivo.ts';
import { handleLiveAction, LIVE_TASK } from './src/ui/aoVivo.ts';

// Botões da notificação do treino. Registrado aqui, e não numa tela, porque o Android pode
// chamar com o app fechado, quando nenhuma tela carrega.
AppRegistry.registerHeadlessTask(LIVE_TASK, () => ({ action, data }: { action: LiveAction; data?: string }) => handleLiveAction(action, data));
