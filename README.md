# Controle financeiro

Sistema pessoal de controle financeiro que roda no navegador, sem instalar nada: contas a pagar, entradas, parcelas, previsão de saldo, simulador de gastos, investimentos e plano para sair das dívidas. Funciona no PC e no celular (pode ser instalado como app) e sincroniza os dados pela nuvem com login do Google.

Feito em HTML, CSS e JavaScript puro, sem etapa de build.

## O que ele faz

- **Movimentações:** entradas e contas a pagar de cada mês, lado a lado. Contas fixas, variáveis e parceladas (com barra de progresso e mês final). Dá para marcar como pago, mudar o valor ou o dia só de um mês e comentar cada conta. Também dá para excluir e desfazer.
- **Previsão e simulador:**
  - resumo do mês;
  - gráfico do saldo dia a dia nos próximos meses (passe o mouse para ver os valores);
  - "E se eu gastar?", que testa um gasto antes de fazer;
  - para onde vai o dinheiro, por categoria;
  - investimentos, com rendimento ao mês ou ao ano, comparação entre CDB, LCI/LCA, Tesouro Selic e poupança, e já descontando o imposto.
- **Dívidas:** lista de dívidas (em aberto, parceladas, quitadas) e um plano que mostra quanto separar por mês, em que ordem pagar e quando o nome fica limpo.
- **Lazer automático:** uma conta que fica com uma porcentagem do que sobra no mês.
- **Celular:** layout responsivo, menu hambúrguer e instalável como app (PWA). Abre mesmo sem internet.
- **Sincronização:** pela nuvem (Firebase, com login do Google) ou por um servidor local no PC.

## Arquivos

| Arquivo | Para que serve |
|---|---|
| `index.html`, `style.css` | A página e o visual |
| `nucleo.js` | Cálculos, salvar/carregar e sincronização |
| `app.js` | Telas e interações |
| `dados.js` | Dados iniciais. Aqui vem **vazio**: os dados de cada pessoa ficam no navegador ou na nuvem |
| `firebase-config.js` | Configuração da nuvem (vem `null`, ou seja, desligada) |
| `firestore.rules` | Regras de segurança do banco na nuvem |
| `manifest.webmanifest`, `sw.js`, `icones/` | Tudo o que faz ele ser instalável como app |
| `servidor.py`, `iniciar-servidor.bat` | Servidor opcional para sincronizar pela rede de casa, sem nuvem |
| `preparar-publicacao.py` / `.bat` | Monta a pasta `publicar/` para colocar o site na internet |

## Como usar

**Só no computador:** abra o `index.html` com um servidor local (por exemplo, a extensão Live Server do VS Code). Os dados ficam salvos no navegador. Use a aba **Backup** para exportar uma cópia.

**PC e celular na mesma rede (sem nuvem):** dê dois cliques em `iniciar-servidor.bat` (precisa do Python) e abra o endereço que aparece na janela.

**Em qualquer lugar (nuvem):**
1. Crie um projeto no [Firebase](https://console.firebase.google.com) e ative **Authentication → Google**.
2. Crie o **Firestore** e cole as regras de `firestore.rules`, trocando `SEU_EMAIL@gmail.com` pelo seu e-mail.
3. Registre um app Web e cole o `firebaseConfig` em `firebase-config.js`.
4. Rode `preparar-publicacao.bat` e publique a pasta `publicar/` numa hospedagem com https (por exemplo, Netlify Drop).
5. Em **Authentication → Configurações → Domínios autorizados**, adicione o endereço do site.
6. Abra o site no celular, entre com o Google e instale. No Android: **⋮ → Instalar app**. No iPhone: **Compartilhar → Adicionar à Tela de Início**.

A configuração do Firebase não é senha. Quem protege os dados é o login e as regras: cada conta só lê e grava os próprios dados, e as regras ainda limitam o acesso a um e-mail.
