# eSTEAMulab — Sistema de empréstimo

Aplicação web para controlar o empréstimo de produtos. Usuários podem criar uma conta, entrar com e-mail e senha ou Google, consultar produtos disponíveis e acompanhar seus empréstimos. Administradores gerenciam produtos, fotos, usuários e empréstimos.

## Atualizações recentes

- **04/12/2026:** a página inicial institucional apresenta fotos do laboratório em um carrossel; administradores podem editar fotos, integrantes, textos, Instagram e Biblioteca em uma área separada.
- **20/10/2026:** o catálogo identifica produtos emprestados e permite agendar reservas para períodos posteriores à previsão de retorno, evitando conflito de datas.
- **20/10/2026:** cada área tem uma busca própria com sugestões exibidas abaixo do campo; no catálogo de empréstimos, a busca considera somente o nome do produto.
- **20/10/2026:** os empréstimos e produtos associados a cada usuário no painel administrativo podem ser expandidos para consultar fotos, descrição, status e datas sem deixar a tabela extensa.
- **20/10/2026:** indicadores de carregamento aparecem junto às listas de dados do Firestore.
- **20/10/2026:** a data da reserva aparece para usuários e administradores, e o rodapé foi centralizado.
- **20/10/2026:** o rodapé identifica Samuel Anderson (criador) e Bruno Ferreira (tester), com links para seus perfis. A surpresa do criador é aberta ao clicar na logo do cartão da tela inicial, sem ação na logo do navbar.

## Requisitos

- Node.js e npm instalados.
- Um projeto Firebase com Authentication e Cloud Firestore habilitados.
- Fotos de produtos compactadas no navegador e salvas no Firestore junto ao cadastro.

## Instalação e execução

Na pasta do projeto, instale as dependências:

```bash
npm install
```

Configure as variáveis do Firebase copiando `.env.example` para `.env.local` e preenchendo os valores do seu app Web Firebase:

```env
VITE_FIREBASE_API_KEY=...
VITE_FIREBASE_AUTH_DOMAIN=...
VITE_FIREBASE_PROJECT_ID=...
VITE_FIREBASE_DATABASE_URL=https://emprestimo-2026-default-rtdb.firebaseio.com
VITE_FIREBASE_MESSAGING_SENDER_ID=...
VITE_FIREBASE_APP_ID=...
VITE_FIREBASE_MEASUREMENT_ID=...
VITE_APPS_SCRIPT_URL=...
```

Inicie o servidor de desenvolvimento na porta **8080**:

```bash
npm start
```

Abra [http://localhost:8080](http://localhost:8080). Para usar o servidor Vite padrão, execute `npm run dev`.

## Publicar no Vercel

Importe o repositório no Vercel usando a pasta raiz do projeto. O Vercel detecta Vite automaticamente; use `npm run build` como comando de build e `dist` como diretório de saída.

Em **Project Settings → Environment Variables**, cadastre as variáveis `VITE_FIREBASE_API_KEY`, `VITE_FIREBASE_AUTH_DOMAIN`, `VITE_FIREBASE_PROJECT_ID`, `VITE_FIREBASE_MESSAGING_SENDER_ID` e `VITE_FIREBASE_APP_ID` com os valores do app Web Firebase. `VITE_FIREBASE_DATABASE_URL` usa por padrão a URL do Realtime Database deste projeto; defina-a apenas se a instância for diferente. `VITE_FIREBASE_MEASUREMENT_ID` e `VITE_APPS_SCRIPT_URL` também são opcionais; o código já usa a implantação atual do Apps Script quando a última variável não está definida. A configuração local em `.env.local` não é enviada ao repositório; depois de cadastrar ou alterar as variáveis no Vercel, faça um novo deploy para incorporá-las ao build.

O componente `@vercel/analytics/react` está incluído no app. A coleta do Vercel Web Analytics exige que o site esteja publicado na Vercel e que Web Analytics esteja habilitado no projeto; a versão publicada somente no Firebase Hosting não envia dados para o painel do Vercel.

## Configuração do Firebase

### Firebase Hosting

Instale a CLI do Firebase e entre na sua conta:

```bash
npm install -g firebase-tools
firebase login
```

Na pasta do projeto, associe-o ao projeto Firebase onde Authentication e Firestore foram configurados:

```bash
firebase use --add
```

Selecione o projeto correto. O comando salva a associação local em `.firebaserc`. Depois, gere o build e publique:

```bash
npm run deploy:firebase
```

O Firebase Hosting serve os arquivos de `dist/` e redireciona as rotas da aplicação React para `index.html`. Ao concluir, a CLI informa os endereços `web.app` e `firebaseapp.com`. Para publicar atualizações, execute `npm run deploy:firebase` novamente.

### Authentication

No Firebase Console, abra **Authentication → Sign-in method** e habilite:

- **E-mail/senha**
- **Google**

Em **Authentication → Settings → Authorized domains**, inclua o domínio onde a aplicação será publicada. O login Google abre uma janela pop-up; permita pop-ups para esse domínio se o navegador bloquear a janela.

O cadastro pelo site cria contas comuns. A aplicação não oferece cadastro de administrador.

### Firestore

Crie o banco em **Firestore Database** e publique as regras necessárias para reservas:

```bash
firebase deploy --only firestore:rules,storage --project emprestimo-2026
```

As reservas e a verificação de conflitos usam transações do Firestore diretamente no navegador; esse fluxo não depende de Cloud Functions nem do plano Blaze. A coleção `itemAvailability` contém somente datas, status e identificadores opacos das reservas, sem nomes, contatos ou códigos. Depois de publicar as regras, um administrador deve entrar no painel uma vez para sincronizar as reservas já existentes. Administradores são identificados pelo campo `role: "admin"` no documento `users/{UID}`.

### Presença em tempo real

O painel usa o Realtime Database e `onDisconnect` para atualizar presença imediatamente e contar cada conta uma única vez, mesmo com várias abas abertas. Publique as regras com `firebase deploy --only database --project emprestimo-2026`. Para que somente administradores leiam a lista, as regras usam uma lista de UIDs no próprio RTDB: no Console Firebase, em **Realtime Database → Dados**, crie `/admins/{UID_DO_ADMIN}` com o valor `true` para cada administrador. Consulte o UID em Authentication → Users ou no ID do documento `users/{UID}` do Firestore. Cada novo administrador deve ser acrescentado manualmente; clientes não podem alterar essa lista. Usuários autenticados só podem gravar a própria presença.

Depois, publique o novo frontend na Vercel. Para conferir o indicador, mantenha uma conta de usuário comum conectada ao site e abra o painel **Usuários** com a conta admin. A política do RTDB é deliberadamente restrita; se o admin não estiver em `/admins`, o painel exibirá erro de leitura de presença.

### Biblioteca e empréstimos de livros

Com uma conta autenticada, abra **Biblioteca** no menu. Usuários podem adicionar vários títulos ao carrinho, reservar todos para o mesmo período e consultar seus códigos em **Meus livros emprestados**. Administradores têm painel com empréstimos ativos, atrasos, tempo com cada livro e ações de devolução para registros importados.

Na aba **Importar planilha**, o administrador pode carregar o catálogo da aba compartilhada do Google Sheets ou enviar um CSV baixado pelo menu **Arquivo → Fazer download → Valores separados por vírgula (.csv)**. A importação lê os dados bibliográficos, os nomes em `NOME` e as datas em `EMPRESTIMO`/`DEVOLUÇÃO`. Títulos repetidos do mesmo autor são agrupados, e os registros de retirada/devolução alimentam o painel administrativo. Registros sem data de devolução são tratados como empréstimos em andamento, com prazo previsto de 30 dias, e podem ser encerrados pelo administrador no painel. Os filtros temáticos de Matemática, Ciências, Tecnologia, Inteligência Artificial, Engenharia/Robótica, Educação e STEM/STEAM são inferidos dos títulos e demais metadados; **Outros** reúne os livros sem correspondência.

O catálogo e as reservas de livros ficam nas coleções `books`, `bookLoans` e `bookAvailability`, separadas dos empréstimos de produtos. Depois de atualizar o código, publique as regras novas com `firebase deploy --only firestore:rules --project emprestimo-2026`.

### Conteúdo do site e fotos

O administrador autenticado encontra **Gerenciar site** no navbar para editar as fotos do carrossel principal, cadastrar integrantes com nome, curso, atuação e foto, além dos textos de Sobre, Instagram e Biblioteca. As imagens são otimizadas e salvas como documentos individuais na coleção `sitePhotos`, seguindo o fluxo usado para fotos dos produtos e sem depender do Firebase Storage. O conteúdo de texto e as referências às imagens ficam em `siteContent/home`. As regras permitem leitura pública das fotos e restringem o envio e a edição a administradores. Para publicar as regras atualizadas, execute `firebase deploy --only firestore:rules --project emprestimo-2026`.

### Criar ou promover um administrador

1. Crie a conta pelo site, usando o e-mail/senha ou Google desejado.
2. No Firebase Console, abra **Authentication → Users** e copie o UID dessa conta.
3. Em **Firestore Database → Data**, abra a coleção `users` e o documento cujo ID é o UID copiado.
4. Altere o campo `role` de `user` para `admin` e salve.

Se o documento ainda não existir, crie `users/{UID}` com os campos `name`, `email`, `role` (`admin`) e `createdAt`. A conta deve existir primeiro em Authentication. O papel não pode ser alterado pelo formulário do site.

### Avisos de devolução por e-mail

As Cloud Functions enviam avisos aos administradores quando alguém solicita uma oficina, quando uma solicitação de oficina é aprovada/recusada/cancelada, quando é criado um empréstimo de produto ou livro e quando seu status muda (retirada, devolução ou cancelamento). Esses e-mails de eventos dependem de Cloud Functions e do plano Blaze; o Apps Script descrito abaixo substitui somente os comunicados de atualização e os lembretes de cadastro incompleto. Os perfis administradores precisam ter `role: "admin"` e um e-mail válido no documento `users/{UID}`.

O envio usa Gmail SMTP no backend. Configure os segredos sem colocá-los no código ou no frontend:

```powershell
firebase functions:secrets:set SMTP_USER
firebase functions:secrets:set SMTP_APP_PASSWORD
firebase deploy --only functions,firestore:rules --project emprestimo-2026
```

`SMTP_USER` é a conta remetente e `SMTP_APP_PASSWORD` é uma senha de app dessa conta. As notificações são tentadas novamente pelo Firebase em caso de falha temporária; o envio ainda depende de credenciais válidas e da disponibilidade/aceitação do Gmail.

Usuários com cadastro incompleto recebem um aviso no site e um e-mail de lembrete. No site, o botão **Meu perfil** permite corrigir os dados e adicionar uma foto; contas Google mostram automaticamente a foto associada à conta.

Fotos de perfil enviadas são otimizadas no navegador e salvas como Data URL no documento do usuário, com limite compatível com o tamanho máximo de documento do Firestore.

Um comunicado geral sobre as novidades é enviado uma única vez para cada conta comum ou administrativa; novas contas também recebem o comunicado ao entrar. Um administrador pode enviar ou completar a campanha pelo botão **Enviar comunicados pendentes** em **Gerenciar site**. O envio é deduplicado, limitado a 50 mensagens por solicitação e sujeito à cota diária do Google; repita a ação para continuar se houver mais contas. Qualquer conta com `role: "admin"` pode iniciar a campanha.

#### Ativar os comunicados no plano Spark

1. Abra o projeto Apps Script correspondente à implantação configurada no site, usando a conta Google institucional que deve aparecer como remetente.
2. Substitua o conteúdo de `Code.gs` pelo arquivo [`apps-script/Code.gs`](./apps-script/Code.gs) e habilite a exibição do manifesto `appsscript.json`, substituindo-o pelo arquivo [`apps-script/appsscript.json`](./apps-script/appsscript.json).
3. Salve e autorize os escopos de envio de e-mail e acesso externo. Em **Implantar → Gerenciar implantações**, edite a implantação Web App existente, selecione uma nova versão e publique-a com **Executar como: eu** e acesso **qualquer pessoa**. Se criar uma implantação nova, defina `VITE_APPS_SCRIPT_URL` no Vercel com a URL terminada em `/exec` e faça um novo deploy do site.
4. Publique as regras atualizadas do Firestore com `firebase deploy --only firestore:rules --project emprestimo-2026`.

O nome exibido será **ESTEAMULAB**; o endereço remetente será o da conta que autorizou e implantou o Apps Script. O endpoint não recebe senha: cada solicitação leva o token Firebase da sessão, e o Firestore valida o perfil e o papel administrativo. Como o navegador não pode ler a resposta do Apps Script, confira **Execuções** no editor Apps Script para confirmar os resultados ou erros. A política do Google Workspace pode impedir acesso público anônimo; nesse caso, o administrador do domínio precisa permitir esse tipo de implantação.

Este caminho pelo Apps Script cobre o comunicado geral e os lembretes de cadastro. Avisos de empréstimos, oficinas, tarefas agendadas e ações administrativas por e-mail continuam dependendo das Cloud Functions e não serão ativados no plano Spark apenas com esta integração.

O menu **Notificações** mostra o comunicado de atualização, avisos sobre solicitações de oficinas e mudanças nos empréstimos. A pessoa pode marcar avisos como lidos, apagá-los individualmente ou limpar todos os que já leu.

### Administração de usuários e atrasos

Em **Gerenciar site**, administradores acompanham a presença em tempo real, veem a contagem de contas online, pesquisam usuários e consultam seus empréstimos atrasados. O painel permite enviar mensagens de texto livre e advertências para a central de notificações. A cada 3 advertências manuais, novos empréstimos do escopo escolhido (produtos, livros ou ambos) são suspensos pelo prazo configurado na terceira advertência; esse ciclo volta a contar para cada grupo de 3 e o contador é preservado ao desbanir. Administradores também podem suspender manualmente por um prazo definido e remover a suspensão por tipo de empréstimo. Desativar/reativar a conta continua preservando a autenticação e o histórico. Mensagens, advertências, suspensões e desbanimentos são gravados diretamente no Firestore e funcionam no Spark após publicar as regras. Para proteger a leitura da presença no Realtime Database, cadastre os UIDs administrativos em `/admins`, conforme a seção **Presença em tempo real**.

A política automática de atrasos pode ser ajustada no próprio painel. Por padrão, uma notificação de advertência é criada após 1 dia de atraso; após 7 dias, novos empréstimos são suspensos por 7 dias, com mais 7 dias por item atrasado adicional e limite de 30 dias. Cada aviso e penalidade é processado uma vez por empréstimo atrasado. A verificação é executada diariamente às 8h no fuso de São Paulo. A política automática de atrasos e desativação/reativação de contas dependem de Cloud Functions; as ações manuais acima não.

Publique as funções e regras atualizadas para habilitar o painel, a presença e a aplicação de penalidades:

```powershell
firebase deploy --only functions,firestore:rules --project emprestimo-2026
```

O painel também reúne uma análise de retiradas de produtos e livros: total de retiradas, empréstimos em andamento, tempo de uso acumulado e os itens mais retirados. Cada perfil tem um histórico integrado dos dois tipos de empréstimo, com situação, datas e tempo de uso. Registros antigos são associados ao perfil por UID/e-mail ou, quando isso não existe, por nome completo somente se o nome for único; registros ambíguos aparecem nas métricas gerais, sem atribuição incorreta.

### Privacidade e cookies

O aviso inicial oferece permitir ou recusar a análise opcional do Vercel; essa análise só é montada após consentimento. A escolha é registrada no perfil autenticado e, para visitantes, no armazenamento local do navegador. O login e outros armazenamentos necessários ao funcionamento não dependem dessa escolha.

O aviso inicial de cookies contém a política de privacidade em uma seção expansível; não há uma página separada de privacidade. O rodapé permite reabrir o aviso em **Preferências de cookies**. Na tela de empréstimos, **Abrir no Gmail** também pode preparar manualmente um lembrete para a pessoa que pegou um item. Na tela **Meus empréstimos**, o tempo restante é atualizado a cada segundo.

### Agendamento de oficinas

A opção **Oficinas** mostra um calendário público com horários livres, pedidos pendentes e oficinas confirmadas. Administradores mantêm a lista de oficinas oferecidas, que aparece como opções no formulário. Usuários entram para escolher uma oficina e informar início/fim, número de participantes, escola e observações opcionais; o responsável vem do perfil. Um pedido pendente segura apenas o intervalo solicitado, e horários consecutivos podem ser reservados. O domingo fica fechado; sábados aceitam somente horários a partir das 12h.

Administradores aprovam/recusam pedidos, cancelam confirmações, configuram o expediente de segunda a sexta e sábado à tarde e bloqueiam/liberam datas específicas. As inscrições são gravadas no Firestore e não sincronizam com Google Agenda. O calendário público mostra apenas o nome da oficina, responsável, horário e estado; os dados da escola e dos participantes ficam restritos ao responsável e aos administradores.

Publique as regras e funções atualizadas para habilitar o fluxo:

```powershell
firebase deploy --only functions,firestore:rules --project emprestimo-2026
```

### Fotos dos produtos

As imagens de produtos são otimizadas no navegador e salvas como Data URL no campo `photoUrl` do produto no Firestore, seguindo o fluxo do repositório S4Solution-Retirada. Imagens PNG, JPEG e WebP de até 20 MB são aceitas; antes de salvar, são redimensionadas e convertidas para JPEG para respeitar o limite de tamanho por documento do Firestore.

## Comandos disponíveis

| Comando | Descrição |
| --- | --- |
| `npm start` | Inicia o servidor na porta 8080, acessível na rede local. |
| `npm run dev` | Inicia o servidor de desenvolvimento Vite. |
| `npm run build` | Gera a versão de produção na pasta `dist/`. |
| `npm test` | Executa os testes automatizados com Vitest. |
| `npm run preview` | Visualiza localmente a versão gerada em `dist/`. |
| `npm run deploy` | Gera a versão de produção e publica no GitHub Pages usando `gh-pages`. |
| `npm run deploy:firebase` | Gera a versão de produção e publica no Firebase Hosting. |

## Estrutura do projeto

```text
src/
├── routes/                 # Telas de login, usuário e administração
├── services/               # Integração Firebase: autenticação, dados e fotos
├── utils/                  # Funções e componentes compartilhados
├── App.jsx                 # Sessão, perfil e navegação principal
├── main.jsx                # Inicialização do React
└── styles.css              # Estilos globais
firestore.rules             # Regras de acesso ao Firestore
firebase.json               # Configuração de deploy das regras Firebase
.env.example                # Modelo das variáveis de configuração
```

## Observação sobre dados antigos

Dados salvos anteriormente no `localStorage` de outro navegador não são migrados automaticamente para o Firestore. Contas locais também precisam ser cadastradas novamente pelo fluxo do Firebase Authentication.
