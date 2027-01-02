# kargo

App Android de treino de academia: mostra a ficha do dia, anota as cargas e conta os descansos, com uma tela feita para usar entre séries.

**a carga certa, na hora certa. o resto é treino.** · kargo · por kairos

- Especificação da v1: documento "kargo v1: especificação" (no projeto do Claude)
- Telas desenhadas: artefato "Telas do kargo"

## Baixar

Cada versão em [Releases](https://github.com/HeitorAnglada/gym-app/releases) traz dois arquivos:

| Arquivo | Onde instalar |
| --- | --- |
| `kargo-celular-…apk` | No celular Android. Baixe e abra. É o app completo e funciona sozinho. |
| `kargo-relogio-…apk` | No relógio com Wear OS (Galaxy Watch4 ou mais novo), opcional. Instala pelo computador: [passo a passo](docs/relogio.md). |

**Não abra o `kargo-relogio` no celular:** os dois têm o mesmo id, e ele tomaria o lugar do kargo. Use os dois da mesma versão.

O GitHub Actions gera os dois a cada push. As versões da `main` são as oficiais; as marcadas "teste" (pré-release) vêm de outras branches. Até o build 53, o arquivo do celular se chamava só `kargo-…apk`.

## Celular e relógio no código

- **Celular:** tudo fora de `wear/`. App em Expo, com as telas em `src/` e os módulos Android em `modules/`.
- **Relógio:** só a pasta `wear/`, um projeto Android separado. Mostra o treino aberto no celular e manda os toques de volta.
- **A ligação entre os dois:** `modules/kargo-treino/` (`Companheiro.kt` e `Relogio.kt`), do lado do celular.

## Estado

A v1 tem: tela de treino (série/descanso, timer que conta pra cima com aviso no alvo, cargas com −/+, troca por substituto, extras, ordem livre, só prioridades), resumo do fim do treino, histórico com calendário e detalhe editável por 7 dias, página de cada exercício (gráfico, recordes, descanso médio), montagem de pastas e fichas pelo app, catálogo de 149 exercícios, controles do Spotify e do YouTube Music na tela de treino, treino pela tela de bloqueio (iniciar série e descanso sem abrir o app), widgets da semana e do mês com os dias treinados, backup em JSON e um tutorial de 5 páginas, que abre no primeiro uso e fica em Ajustes › ajuda.

## Rodar

```bash
npm install
npx expo start          # abre no Expo Go ou num development build
npm test                # regras do treino e um treino inteiro com SQLite de verdade (node:test)
npm run typecheck
npm run lint
```

## Gerar o APK pelo EAS

```bash
npx eas-cli@latest build --platform android --profile preview      # APK para instalar direto
npx eas-cli@latest build --platform android --profile production   # AAB para a Play Store
```

## Sua ficha pronta

`npm run backup:heitor -- kargo-backup-heitor.json` gera um backup com o catálogo e a pasta "Hipertrofia ABC" (A1 → B → A2, com as cargas atuais). No app: engrenagem › Importar backup.

## Compartilhar ficha

Em Fichas › abra uma ficha › botão de compartilhar: mostra um QR code e manda um link. A ficha inteira vai dentro do link (`src/domain/compartilhar.ts`), sem servidor e sem as cargas. Quem recebe toca no link, lê o QR code ou cola a mensagem em + ficha › Importar de alguém.

O link abre a página `docs/index.html`, que passa a ficha para o app. Ela precisa do GitHub Pages ligado: Settings → Pages → branch `main`, pasta `/docs`.

## Grupos

A aba Grupos mostra o progresso dos amigos: placar da semana por treinos feitos, atividade e recordes. Só entra quem recebe o convite (link ou QR code, até 20 pessoas), e o login com Google só existe para isso: o treino continua sem conta e sem internet. As cargas começam escondidas.

- Usa o Firebase (projeto `kargo-ec2a1`, plano grátis): Authentication com Google e Firestore. O celular manda só o resumo da semana e do mês, o último recorde e os treinos dos últimos 30 dias (letra, duração, recordes).
- As permissões estão em `firestore.rules`. Mudou o arquivo, cole o conteúdo em Firebase › Firestore › Rules › Publish.
- `npm run test:regras` testa as regras e o fluxo entre várias pessoas no emulador do Firestore (precisa de Java 21).
- O login só aceita APK assinado com a chave cadastrada no projeto do Firebase (SHA-1).
- O link do convite abre `docs/grupo/index.html` no GitHub Pages.

## Treinar junto

Dois celulares na mesma academia começam o mesmo treino na mesma hora: um chama pelo QR code ou link, o outro entra, e cada um vê a última série do outro e de quem é a vez no aparelho. A carga de cada um vem do próprio histórico. Precisa da conta Google, como os grupos; sem internet o treino segue normal.

- Um documento por dupla no Firestore (`duplas/{código}`). Cada celular grava só quando uma série termina ou o treino acaba: um treino de 25 séries por pessoa dá umas 55 gravações e 115 leituras, somando os dois.
- Quem chamou apaga o documento na próxima dupla, ou ao abrir o app 12 horas depois.
- O link abre `docs/junto/index.html` no GitHub Pages.

## Estrutura

| Pasta | O que tem |
| --- | --- |
| `src/app/` | Telas (Expo Router). `(tabs)/` são as 4 abas. |
| `src/domain/` | Regras puras e testadas: progressão dupla, estagnação, próxima ficha, descanso, séries do treino, edição de fichas, datas. |
| `src/db/` | Esquema SQLite com migrações, consultas, backup e as ações da tela de treino (`treino.ts`). |
| `src/data/` | Catálogo de exercícios e a ficha do Heitor. |
| `assets/exercicios/` | Vídeo de cada exercício (`<key>.mp4`, 720×496, sem som, menos de 300 KB), listados em `src/data/videos.ts`. Sem vídeo, aparece o boneco desenhado. |
| `src/ui/` | Cores, fontes, ícones e componentes. |
| `modules/kargo-treino/` | Módulo Android (Kotlin) da notificação do treino: relógio, barra e botões na tela de bloqueio, e o cartão que o relógio (Wear OS) espelha quando o ajuste "Treino no relógio" está ligado. Os botões rodam a tarefa JS registrada em `index.ts`. |
| `wear/` | App do relógio (Kotlin, Compose para Wear OS): mostra o treino aberto no celular e manda os toques de volta. Projeto Gradle à parte, com o mesmo id e a mesma chave do app. Como instalar: `docs/relogio.md`. |
| `modules/kargo-spotify/` | Módulo Android (Kotlin) que lê e controla a música do Spotify e do YouTube Music pela sessão de mídia do sistema. Precisa do acesso a notificações, não usa login nem a API deles, e não funciona no Expo Go. |
| `modules/kargo-widgets/` | Módulo Android (Kotlin) dos widgets da semana e do mês na tela inicial. Mostra os dias que o app manda (`src/db/widgets.ts`); não abre o banco. |

Os dados ficam só no aparelho. Toda tabela tem id UUID, `updated_at` e `deleted_at`, para a sincronização com login entrar depois sem migrar dados.

## Créditos

Boneco dos vídeos: "Generalized Human Body", de [tashtego](https://sketchfab.com/3d-models/generalized-human-body-ff827a4f988d4ebbb7435e579e72848e), licença CC BY-NC 4.0 (**uso não comercial**), modificado (sem cores, novo esqueleto e animação).
