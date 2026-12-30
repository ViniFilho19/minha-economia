'use strict';

/* ===================== Utilidades ===================== */
const CHAVE = 'controle-financeiro-v1';
const MESES_PROJECAO = 12;

const pad = n => String(n).padStart(2, '0');
const iso = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hoje = () => iso(new Date());
const mesDe = data => data.slice(0, 7);
const uid = () => Math.random().toString(36).slice(2, 10);
const brl = v => (v || 0).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
const dataBR = d => { const [y, m, dd] = d.split('-'); return `${dd}/${m}/${y}`; };
const diaMes = d => { const [, m, dd] = d.split('-'); return `${dd}/${m}`; };
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = id => document.getElementById(id);

function somaMeses(ym, n) {
  let [y, m] = ym.split('-').map(Number);
  m += n;
  y += Math.floor((m - 1) / 12);
  m = ((m - 1) % 12 + 12) % 12 + 1;
  return `${y}-${pad(m)}`;
}
const diasNoMes = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m, 0).getDate(); };
const ultimoDia = ym => `${ym}-${pad(diasNoMes(ym))}`;
const nomeMes = ym => {
  const [y, m] = ym.split('-').map(Number);
  return new Date(y, m - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });
};
const LAZER_PCT = 0.9;
const diaNum = d => { const [y, m, dd] = d.split('-').map(Number); return Date.UTC(y, m - 1, dd) / 86400000; };


let estado = null; // carregado em app.js, depois de dados.js

function carregar() {
  try {
    const bruto = localStorage.getItem(CHAVE);
    if (bruto) {
      const dados = migrar(JSON.parse(bruto));
      localStorage.setItem(CHAVE, JSON.stringify(dados));
      return dados;
    }
  } catch (e) { /* ignora dados corrompidos */ }
  return dadosIniciais();
}
function salvar() {
  localStorage.setItem(CHAVE, JSON.stringify(estado));
  marcarMudanca();
  render();
}

/* ===================== Sincronização (nuvem ou servidor do PC) ===================== */
// Nuvem (Firebase, se firebase-config.js estiver preenchido): entra com o Google e os dados
// ficam na sua conta. Senão, com o servidor do PC ligado (iniciar-servidor.bat), os aparelhos
// conversam com ele. Sem nenhum dos dois, tudo continua salvo só neste navegador.
const SYNC_PORTA = 5600;
const SYNC_META = CHAVE + '-sync';          // { rev, pendente, dono }: última versão sincronizada
const SYNC_ANTES = CHAVE + '-antes-sync';   // cópia do que este aparelho tinha antes de receber outra versão
const sync = { url: null, rev: 0, pendente: false, dono: null, edicoes: 0, enviando: false, timer: null, status: 'local', nuvem: false };
let transporte = null; // { ler(), gravar(base, estado, forcar), ouvir?(cb) }
try { Object.assign(sync, JSON.parse(localStorage.getItem(SYNC_META)) || {}); } catch (e) { /* sem dados */ }
if (location.protocol.startsWith('http')) {
  sync.url = (String(location.port) === String(SYNC_PORTA) ? '' : `${location.protocol}//${location.hostname}:${SYNC_PORTA}`) + '/api/dados';
}
function guardarMetaSync() { localStorage.setItem(SYNC_META, JSON.stringify({ rev: sync.rev, pendente: sync.pendente, dono: sync.dono })); }

// --- servidor do PC ---
const transporteServidor = {
  async ler() {
    const r = await fetch(sync.url, { cache: 'no-store' });
    if (!r.ok) throw new Error(r.status);
    return r.json();
  },
  async gravar(base, dados, forcar) {
    const r = await fetch(sync.url, { method: 'PUT', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ base, estado: dados, forcar }) });
    if (r.status === 409) return { conflito: await r.json() };
    if (!r.ok) throw new Error(r.status);
    return { rev: (await r.json()).rev };
  },
};

// --- nuvem (Firestore): um documento por pessoa, em financas/{uid} ---
function transporteNuvem(db, uid) {
  const ref = db.collection('financas').doc(uid);
  const ler = d => ({ rev: d.rev, atualizadoEm: d.atualizadoEm, estado: JSON.parse(d.estado) });
  return {
    async ler() {
      const s = await ref.get({ source: 'server' });
      return s.exists ? ler(s.data()) : { rev: 0, estado: null };
    },
    gravar(base, dados, forcar) {
      return db.runTransaction(async t => {
        const s = await t.get(ref);
        const d = s.exists ? s.data() : null;
        if (d && d.rev !== base && !forcar) return { conflito: ler(d) };
        const agora = new Date().toISOString();
        const rev = (d ? d.rev : 0) + 1;
        t.set(ref, { rev, atualizadoEm: agora, estado: JSON.stringify(dados) });
        if (d) t.set(ref.collection('copias').doc(agora.slice(0, 10)), d); // cópia de segurança: uma por dia
        return { rev };
      });
    },
    ouvir(cb) { return ref.onSnapshot(s => { if (!s.metadata.hasPendingWrites) cb(); }, () => {}); },
  };
}

function marcarMudanca() {
  sync.pendente = true;
  sync.edicoes++;
  guardarMetaSync();
  clearTimeout(sync.timer);
  sync.timer = setTimeout(enviarDados, 600);
}

function mostrarSync(status) {
  sync.status = status;
  const el = document.getElementById('syncStatus');
  if (!el) return;
  const textos = {
    ok: ['Sincronizado', sync.nuvem ? 'Tudo salvo na nuvem' : 'PC e celular com os mesmos dados'],
    salvando: ['Salvando…', sync.nuvem ? 'Enviando a mudança para a nuvem' : 'Enviando a mudança para o servidor'],
    offline: [sync.rev ? 'Sem conexão' : 'Só neste aparelho', sync.rev
      ? 'Sem internet agora. As mudanças ficam guardadas aqui e são enviadas quando a conexão voltar.'
      : 'Para usar no PC e no celular, ligue o servidor (iniciar-servidor.bat) ou a nuvem'],
  };
  const [txt, dica] = textos[status] || textos.offline;
  el.className = 'sync-status ' + status;
  el.textContent = txt;
  el.title = dica;
}

// algo sendo editado agora: não troca os dados por baixo do usuário
const ocupadoEditando = () => !!document.querySelector('dialog[open]') ||
  !!(document.activeElement && document.activeElement.matches && document.activeElement.matches('input, textarea, select'));
// dados sem nada lançado (aparelho novo): não vale oferecer "usar os daqui"
const dadosVazios = d => !d || (!(d.recorrentes || []).length && !(d.avulsos || []).length);

async function enviarDados(forcar = false) {
  if (!transporte) return mostrarSync('offline');
  if (sync.enviando) { clearTimeout(sync.timer); sync.timer = setTimeout(enviarDados, 800); return; }
  clearTimeout(sync.timer);
  sync.enviando = true;
  const marca = sync.edicoes;
  mostrarSync('salvando');
  try {
    const r = await transporte.gravar(sync.rev, estado, forcar === true);
    if (r.conflito) {
      sync.enviando = false;
      return receberDados(r.conflito, true);
    }
    sync.rev = r.rev;
    if (sync.edicoes === marca) sync.pendente = false; // mudou algo enquanto enviava? manda de novo
    guardarMetaSync();
    mostrarSync('ok');
    if (sync.pendente) sync.timer = setTimeout(enviarDados, 300);
  } catch (e) {
    mostrarSync('offline');
  } finally {
    sync.enviando = false;
  }
}

// Troca os dados deste aparelho pelos de lá (guardando uma cópia dos daqui)
function receberDados(srv, conflito) {
  const antes = JSON.stringify(estado);
  const mudou = antes !== JSON.stringify(srv.estado);
  if (mudou && !dadosVazios(estado) && (conflito || sync.pendente || !sync.rev)) localStorage.setItem(SYNC_ANTES, antes);
  estado = migrar(srv.estado);
  sync.rev = srv.rev;
  sync.pendente = false;
  guardarMetaSync();
  localStorage.setItem(CHAVE, JSON.stringify(estado));
  mostrarSync('ok');
  if (!mudou) return;
  render();
  if (conflito || !sync.primeiraVez) {
    avisar(conflito ? 'Os dados tinham mudado no outro aparelho: carreguei a versão mais nova' : 'Dados atualizados com o outro aparelho',
      conflito ? { texto: 'Usar a deste aparelho', fn: usarDadosDesteAparelho } : undefined);
  }
}
function usarDadosDesteAparelho() {
  const copia = localStorage.getItem(SYNC_ANTES);
  if (!copia) return;
  estado = migrar(JSON.parse(copia));
  localStorage.setItem(CHAVE, JSON.stringify(estado));
  sync.pendente = true;
  guardarMetaSync();
  render();
  enviarDados(true);
  avisar('Os dados deste aparelho foram enviados para o outro');
}

async function verificarServidor() {
  if (!transporte) return mostrarSync('offline');
  if (sync.enviando) return;
  try {
    const srv = await transporte.ler();
    if (!srv.estado) { sync.pendente = true; return enviarDados(true); } // ainda vazio: começa com os dados daqui
    if (srv.rev === sync.rev) return sync.pendente ? enviarDados() : mostrarSync('ok');
    if (ocupadoEditando()) return mostrarSync('ok'); // atualiza quando terminar de editar
    if (!sync.rev) {
      // primeira vez deste aparelho: fica com os dados de lá, mas guarda os daqui
      localStorage.removeItem(SYNC_ANTES);
      receberDados(srv, false);
      if (localStorage.getItem(SYNC_ANTES)) {
        avisar('Este aparelho agora usa os mesmos dados do outro', { texto: 'Usar os daqui', fn: usarDadosDesteAparelho });
      }
      return;
    }
    receberDados(srv, sync.pendente);
  } catch (e) {
    if (e && e.code === 'permission-denied') return negarAcesso();
    mostrarSync('offline');
  }
}

/* ----- Entrar com o Google (só quando a nuvem está configurada) ----- */
const FIREBASE_VERSAO = '10.12.2';
const carregarScript = src => new Promise((ok, erro) => {
  const s = document.createElement('script');
  s.src = src; s.onload = ok; s.onerror = erro;
  document.head.appendChild(s);
});
function telaLogin(mostrar, msg) {
  const t = document.getElementById('telaLogin');
  if (!t) return;
  t.hidden = !mostrar;
  document.body.classList.toggle('sem-login', mostrar);
  const m = document.getElementById('loginMsg');
  if (m) { m.textContent = msg || ''; m.hidden = !msg; }
}
function negarAcesso() {
  telaLogin(true, 'Esta conta do Google não tem acesso a este sistema. Entre com a sua conta.');
  if (window.firebase && firebase.auth) firebase.auth().signOut();
}
async function entrarComGoogle() {
  const auth = firebase.auth();
  const provedor = new firebase.auth.GoogleAuthProvider();
  provedor.setCustomParameters({ prompt: 'select_account' });
  const appInstalado = matchMedia('(display-mode: standalone)').matches || navigator.standalone;
  try {
    if (appInstalado) { sessionStorage.setItem('login-redirect', '1'); await auth.signInWithRedirect(provedor); }
    else await auth.signInWithPopup(provedor);
  } catch (e) {
    if (e.code === 'auth/popup-blocked' || e.code === 'auth/operation-not-supported-in-this-environment') {
      sessionStorage.setItem('login-redirect', '1');
      auth.signInWithRedirect(provedor);
    }
    else if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') telaLogin(true, 'Não deu para entrar: ' + (e.message || e.code));
  }
}
function sairDaConta() {
  if (!confirm('Sair da conta neste aparelho? Os dados continuam guardados na nuvem.')) return;
  firebase.auth().signOut();
}

async function iniciarNuvem() {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg) return false;
  sync.nuvem = true;
  // nunca entrou neste aparelho: já mostra a tela de entrada enquanto carrega
  const LOGADO = CHAVE + '-logado';
  if (!localStorage.getItem(LOGADO)) telaLogin(true);
  try {
    const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSAO}/`;
    await carregarScript(base + 'firebase-app-compat.js');
    await Promise.all([carregarScript(base + 'firebase-auth-compat.js'), carregarScript(base + 'firebase-firestore-compat.js')]);
  } catch (e) {
    // sem internet ao abrir: usa o que está salvo aqui e tenta de novo depois
    mostrarSync('offline');
    window.addEventListener('online', () => location.reload(), { once: true });
    return true;
  }
  firebase.initializeApp(cfg);
  const auth = firebase.auth();
  if (sessionStorage.getItem('login-redirect')) {
    sessionStorage.removeItem('login-redirect');
    auth.getRedirectResult().catch(e => telaLogin(true, 'Não deu para entrar: ' + (e.message || e.code)));
  }
  let pararDeOuvir = null;
  auth.onAuthStateChanged(user => {
    if (pararDeOuvir) { pararDeOuvir(); pararDeOuvir = null; }
    const conta = document.getElementById('contaNuvem');
    if (!user) {
      localStorage.removeItem(LOGADO);
      transporte = null;
      if (conta) conta.hidden = true;
      telaLogin(true);
      return;
    }
    localStorage.setItem(LOGADO, '1');
    telaLogin(false);
    if (conta) { conta.hidden = false; document.getElementById('contaEmail').textContent = user.email; }
    if (sync.dono !== user.uid) { sync.dono = user.uid; sync.rev = 0; guardarMetaSync(); } // outra conta/fonte: começa do zero
    transporte = transporteNuvem(firebase.firestore(), user.uid);
    sync.primeiraVez = true;
    verificarServidor().finally(() => { sync.primeiraVez = false; });
    pararDeOuvir = transporte.ouvir(() => { if (!sync.enviando) verificarServidor(); });
  });
  return true;
}

async function iniciarSync() {
  const eNuvem = await iniciarNuvem();
  if (!eNuvem) {
    if (sync.url) transporte = transporteServidor;
    if (sync.dono !== 'servidor') { sync.dono = 'servidor'; if (!sync.url) sync.rev = 0; guardarMetaSync(); }
    sync.primeiraVez = true;
    verificarServidor().finally(() => { sync.primeiraVez = false; });
    setInterval(() => { if (!document.hidden) verificarServidor(); }, 15000);
  }
  window.addEventListener('focus', verificarServidor);
  window.addEventListener('online', verificarServidor);
  document.addEventListener('visibilitychange', () => { if (!document.hidden) verificarServidor(); });
}

/* ===================== Cálculos ===================== */
// Último mês da conta fixa: fim das parcelas ou o mês em que foi encerrada ("ate"), o que vier antes
function fimRecorrente(r) {
  const fimParcelas = r.parcelas ? somaMeses(r.inicio, Number(r.parcelas) - 1) : null;
  if (r.ate && (!fimParcelas || r.ate < fimParcelas)) return r.ate;
  return fimParcelas;
}

// Gera todos os lançamentos (fixos + avulsos) entre dois meses (inclusive)
function gerarEventos(deMes, ateMes) {
  const eventos = [];
  for (const r of estado.recorrentes) {
    const fim = fimRecorrente(r);
    let ym = r.inicio > deMes ? r.inicio : deMes;
    const ate = fim && fim < ateMes ? fim : ateMes;
    while (ym <= ate) {
      const chave = `${r.id}|${ym}`;
      const oc = estado.ocorrencias[chave] || {};
      if (oc.removido) { ym = somaMeses(ym, 1); continue; } // excluída só neste mês
      const dia = Math.min(Number(oc.dia ?? r.dia), diasNoMes(ym));
      let parcela = '';
      let parcelaAtual = null;
      if (r.parcelas) {
        const [y0, m0] = r.inicio.split('-').map(Number);
        const [y1, m1] = ym.split('-').map(Number);
        parcelaAtual = (y1 - y0) * 12 + (m1 - m0) + 1;
        parcela = ` (${parcelaAtual}/${r.parcelas})`;
      }
      eventos.push({
        chave, origem: 'rec', ref: r, mesRef: ym,
        data: `${ym}-${pad(dia)}`,
        descricao: r.descricao + parcela,
        nome: r.descricao,
        parcela: parcelaAtual ? { atual: parcelaAtual, total: Number(r.parcelas), fim: fim } : null,
        tipo: r.tipo,
        valor: oc.valor ?? Number(r.valor),
        // conta que é uma porcentagem da sobra do mês (ex.: lazer = 90%), calculada abaixo
        auto: !!r.percentualSobra && oc.valor === undefined,
        categoria: r.categoria,
        comentario: oc.comentario ?? r.comentario ?? '',
        pago: !!oc.pago,
        // mudado só neste mês (valor ou dia diferente do padrão da conta fixa)
        soEsteMes: (oc.valor !== undefined && !oc.congelado) || oc.dia !== undefined,
      });
      ym = somaMeses(ym, 1);
    }
  }
  for (const a of estado.avulsos) {
    // "mes" = mês em que o dinheiro é usado nas contas; "data" = dia em que cai de verdade
    const ym = a.mes || mesDe(a.data);
    if (ym < deMes || ym > ateMes) continue;
    eventos.push({
      chave: `av|${a.id}`, origem: 'av', ref: a, mesRef: ym,
      data: a.data, descricao: a.descricao, tipo: a.tipo, valor: Number(a.valor),
      categoria: a.categoria, comentario: a.comentario || '', pago: !!a.pago,
    });
  }
  calcularPorcentagensDaSobra(eventos);
  // mesma data: entradas antes das saídas
  eventos.sort((x, y) => x.data.localeCompare(y.data) || (x.tipo === 'entrada' ? -1 : 1) - (y.tipo === 'entrada' ? -1 : 1));
  return eventos;
}

// Contas automáticas (ex.: lazer = 90% da sobra): sobra = entradas do mês − todas as outras saídas do mês
function calcularPorcentagensDaSobra(eventos) {
  const porMes = {};
  for (const e of eventos) (porMes[e.mesRef] = porMes[e.mesRef] || []).push(e);
  for (const lista of Object.values(porMes)) {
    const autos = lista.filter(e => e.auto);
    if (!autos.length) continue;
    const sobra = lista.filter(e => !e.auto)
      .reduce((s, e) => s + (e.tipo === 'entrada' ? e.valor : -e.valor), 0);
    for (const e of autos) e.valor = Math.max(0, Math.round(sobra * e.ref.percentualSobra * 100) / 100);
  }
}

// Saldo previsto: parte do saldo atual e aplica só o que ainda está pendente
function projetar() {
  const h = hoje();
  const inicio = mesDe(h);
  const fim = somaMeses(inicio, MESES_PROJECAO);
  const eventos = gerarEventos(inicio, fim);
  let saldo = Number(estado.saldo) || 0;
  const pontos = [{ data: h, saldo }];
  const saldoPorChave = {};
  for (const e of eventos) {
    if (e.pago) continue;
    saldo += e.tipo === 'entrada' ? e.valor : -e.valor;
    saldoPorChave[e.chave] = saldo;
    pontos.push({ data: e.data < h ? h : e.data, saldo, evento: e });
  }
  return { pontos, saldoPorChave, fim };
}

function saldoNoDia(proj, data) {
  let s = proj.pontos[0].saldo;
  for (const p of proj.pontos) { if (p.data <= data) s = p.saldo; else break; }
  return s;
}

function menorSaldoDepois(proj, data) {
  let menor = { saldo: saldoNoDia(proj, data), data };
  for (const p of proj.pontos) {
    if (p.data > data && p.saldo < menor.saldo) menor = { saldo: p.saldo, data: p.data };
  }
  return menor;
}

/* ===================== Ações ===================== */
function ocorrencia(chave) {
  return (estado.ocorrencias[chave] = estado.ocorrencias[chave] || {});
}

// Marca uma conta fixa como paga. Uma conta automática (lazer) fica com o valor do momento em que foi paga.
function definirPagoFixa(ev, pago) {
  const oc = ocorrencia(ev.chave);
  oc.pago = pago;
  if (pago && ev.auto) { oc.valor = ev.valor; oc.congelado = true; }
  if (!pago && oc.congelado) { delete oc.valor; delete oc.congelado; }
}

function marcarPago(ev, pago) {
  const sinal = ev.tipo === 'entrada' ? 1 : -1;
  if (ev.origem === 'rec') definirPagoFixa(ev, pago);
  else ev.ref.pago = pago;
  estado.saldo = arred(Number(estado.saldo) + sinal * ev.valor * (pago ? 1 : -1));
  estado.saldoAtualizadoEm = hoje();
  avisar(pago
    ? `${ev.descricao} marcado como ${ev.tipo === 'entrada' ? 'recebido' : 'pago'}. Saldo agora: ${brl(estado.saldo)}`
    : `Desmarcado. Saldo agora: ${brl(estado.saldo)}`);
  salvar();
}

function mudarValor(ev, novo) {
  if (isNaN(novo) || novo < 0) return render();
  if (ev.pago) {
    const sinal = ev.tipo === 'entrada' ? 1 : -1;
    estado.saldo = arred(Number(estado.saldo) + sinal * (novo - ev.valor));
  }
  if (ev.origem === 'rec') ocorrencia(ev.chave).valor = novo;
  else ev.ref.valor = novo;
  salvar();
}

function mudarComentario(ev, texto) {
  if (ev.origem === 'rec') ocorrencia(ev.chave).comentario = texto;
  else ev.ref.comentario = texto;
  salvar();
}

const arred = v => Math.round(v * 100) / 100;

let toastTimer;
// Aviso no rodapé. Com "acao" ({ texto, fn }), mostra um botão (ex.: Desfazer) e fica mais tempo na tela.
function avisar(msg, acao) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.toggle('com-acao', !!acao);
  if (acao) {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = acao.texto;
    b.onclick = () => { t.classList.remove('mostrar'); acao.fn(); };
    t.append(b);
  }
  t.classList.add('mostrar');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('mostrar'), acao ? 10000 : 3000);
}

/* ===================== Gráfico ===================== */
// Gráfico de saldo previsto (SVG) para os próximos 6 meses
// Agrupa a projeção por dia: saldo no fim de cada dia e o que aconteceu nele
function diasDaProjecao(proj, ate) {
  const dias = [];
  for (const p of proj.pontos) {
    if (p.data > ate) break;
    let d = dias[dias.length - 1];
    if (!d || d.data !== p.data) dias.push(d = { data: p.data, saldo: p.saldo, inicio: p.evento ? null : p.saldo, eventos: [] });
    d.saldo = p.saldo;
    if (p.evento) d.eventos.push(p.evento);
  }
  return dias;
}
const diaParaData = n => new Date(n * 86400000).toISOString().slice(0, 10);

function graficoSVG(proj) {
  const h = hoje();
  const fim = `${somaMeses(mesDe(h), 6)}-01`;
  const dias = diasDaProjecao(proj, fim);
  const ultimo = dias[dias.length - 1];
  const serie = [...dias, { data: fim, saldo: ultimo.saldo, eventos: [] }];

  const W = 900, H = 240, ml = 70, mr = 16, mt = 14, mb = 30;
  const x0 = diaNum(h), x1 = diaNum(fim);
  const vals = serie.map(p => p.saldo);
  let yMin = Math.min(0, ...vals), yMax = Math.max(0, ...vals);
  if (yMax === yMin) yMax = yMin + 100;
  const folga = (yMax - yMin) * 0.08;
  yMin -= folga; yMax += folga;
  const X = d => ml + (diaNum(d) - x0) / (x1 - x0) * (W - ml - mr);
  const Y = v => mt + (yMax - v) / (yMax - yMin) * (H - mt - mb);

  let caminho = `M${X(serie[0].data)},${Y(serie[0].saldo)}`;
  for (let i = 1; i < serie.length; i++) {
    caminho += ` H${X(serie[i].data)} V${Y(serie[i].saldo)}`;
  }

  let marcas = '';
  for (let i = 1; i <= 6; i++) {
    const ym = somaMeses(mesDe(h), i);
    const d = `${ym}-01`;
    const nome = new Date(...ym.split('-').map((n, k) => k ? Number(n) - 1 : Number(n)), 1)
      .toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
    marcas += `<line x1="${X(d)}" x2="${X(d)}" y1="${mt}" y2="${H - mb}" stroke="#ecdcbc"/>
      <text x="${X(d) + 4}" y="${H - 10}" font-size="12" fill="#5b6f7d">${nome}</text>`;
  }
  const eixo = [yMax - folga, (yMax + yMin) / 2, yMin + folga].map(v =>
    `<text x="${ml - 8}" y="${Y(v) + 4}" font-size="11" fill="#5b6f7d" text-anchor="end">${brl(v).replace(',00', '')}</text>`).join('');

  const negativos = serie.filter(p => p.saldo < 0)
    .map(p => `<circle cx="${X(p.data)}" cy="${Y(p.saldo)}" r="3.5" fill="#C1121F"/>`).join('');

  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Previsão do saldo">
    <defs>
      <linearGradient id="gradArea" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stop-color="#669BBC" stop-opacity=".45"/>
        <stop offset="1" stop-color="#669BBC" stop-opacity="0"/>
      </linearGradient>
    </defs>
    <rect x="${ml}" y="${Y(0)}" width="${W - ml - mr}" height="${Math.max(0, H - mb - Y(0))}" fill="#C1121F" opacity=".1"/>
    ${marcas}${eixo}
    <path d="${caminho} V${Y(0)} H${X(serie[0].data)} Z" fill="url(#gradArea)"/>
    <line x1="${ml}" x2="${W - mr}" y1="${Y(0)}" y2="${Y(0)}" stroke="#C1121F" stroke-dasharray="4 4"/>
    <text x="${W - mr - 4}" y="${Y(0) + 14}" font-size="11" fill="#780000" text-anchor="end">zona vermelha</text>
    <path d="${caminho}" fill="none" stroke="#003049" stroke-width="2.5" stroke-linejoin="round"/>
    ${negativos}
    <g class="mira" visibility="hidden">
      <line class="mira-linha" y1="${mt}" y2="${H - mb}" stroke="#003049" stroke-width="1" stroke-dasharray="3 3"/>
      <circle class="mira-ponto" r="5" fill="#fff" stroke="#003049" stroke-width="2.5"/>
    </g>
  </svg>`;

  const menor = serie.reduce((m, p) => p.saldo < m.saldo ? p : m, serie[0]);
  const info = menor.saldo < 0
    ? `<i class="ponto ruim"></i>Pelo que está lançado, você entra no vermelho por volta de <b>${dataBR(menor.data)}</b> (saldo de <b>${brl(menor.saldo)}</b>).`
    : `<i class="ponto bom"></i>Pelo que está lançado, você não fica no vermelho nos próximos 6 meses. O saldo mais baixo é <b>${brl(menor.saldo)}</b> em ${dataBR(menor.data)}.`;
  // dados para a dica ao passar o mouse
  const meta = { W, H, ml, mr, x0, x1, dias, X, Y, fim };
  return { svg, info, meta };
}
