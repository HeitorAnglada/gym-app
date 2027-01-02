# kargo no relógio

Para Galaxy Watch4 ou mais novo e outros relógios com Wear OS 3 em diante. O relógio mostra o treino aberto no celular, que precisa estar por perto.

Os dois APKs saem juntos em cada [release](https://github.com/HeitorAnglada/gym-app/releases): `kargo-celular-…apk` é o do celular, `kargo-relogio-…apk` é o do relógio. Instale os dois da mesma release.

**Não abra o `kargo-relogio` no celular.** Os dois têm o mesmo id, então ele tomaria o lugar do kargo. Se acontecer, não desinstale: instale o `kargo-celular-…apk` por cima e seus treinos voltam.

## Instalar no relógio

O relógio não abre APK direto: a instalação é pelo computador, no mesmo Wi-Fi.

1. **No relógio, ligue o modo desenvolvedor.** Configurações > Sobre o relógio > Informações do software, e toque várias vezes em "Versão do software".
2. **Ligue a depuração sem fio.** Configurações > Opções do desenvolvedor > Depuração sem fio. A tela mostra um endereço, como `192.168.0.20:41234`.
3. **No computador, instale o adb.** No Windows, abra o PowerShell, rode `winget install Google.PlatformTools` e abra uma janela nova.
4. **Pareie.** No relógio, em Depuração sem fio, toque em "Parear novo dispositivo". Com o endereço e o código que aparecem ali:

       adb pair ENDERECO_DO_PAREAMENTO

5. **Conecte e instale.** Agora com o endereço do passo 2, que é outro:

       adb connect ENDERECO_DO_PASSO_2
       adb -s ENDERECO_DO_PASSO_2 install -r kargo-relogio-1.0.0-buildN.apk

6. Abra o kargo no relógio uma vez e permita as notificações. Depois desligue a depuração sem fio, que gasta bateria.

## Usar

No kargo do celular, ligue Ajustes > Treino no relógio e inicie um treino.

- O botão de baixo inicia a série ou o descanso.
- Tocar na carga abre o ajuste de carga e repetições.
- No fim do descanso o relógio vibra, mesmo com a tela apagada.
- Treinando junto, aparece a última série do amigo e quando o aparelho fica livre.
- Com o treino aberto, o mostrador ganha um atalho para o app.
