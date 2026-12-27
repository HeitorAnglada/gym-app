import { CameraView } from 'expo-camera';

/**
 * Abre o leitor de QR code do Google (não pede permissão de câmera) e devolve o texto lido,
 * ou null se a pessoa fechou. Dá erro quando o celular não tem o leitor.
 */
export async function readQrCode(): Promise<string | null> {
  let sub: { remove: () => void } | undefined;
  try {
    return await new Promise<string>((resolve, reject) => {
      sub = CameraView.onModernBarcodeScanned((e) => resolve(e.raw ?? e.data));
      CameraView.launchScanner({ barcodeTypes: ['qr'] }).catch(reject);
    });
  } catch (e) {
    if (/cancel/i.test(`${(e as { code?: string }).code} ${(e as Error).message}`)) return null;
    throw e;
  } finally {
    sub?.remove();
  }
}
