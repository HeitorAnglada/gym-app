import { requireOptionalNativeModule } from 'expo';

/** null no iOS, na web e no Expo Go. `show` recebe um LiveState (src/db/aoVivo.ts) em JSON. */
export const liveNative = requireOptionalNativeModule<{ show(state: string): Promise<boolean>; hide(): Promise<void>; restOver(): Promise<void>; testWatch(alertChannel: string): Promise<void> }>('KargoTreino');

/**
 * Número do último pedido de mostrar ou esconder. Montar o que mostrar leva umas consultas; quem
 * termina e vê que veio outro pedido depois desiste, para um estado velho não cobrir o novo.
 */
export const liveOrder = { last: 0 };
