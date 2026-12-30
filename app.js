'use strict';
/* Tela principal: usa os mesmos dados e cálculos do nucleo.js */
estado = carregar(); // dados.js já carregou: lê o que está salvo neste aparelho

const MESES_CURTOS = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
const CATEGORIAS_BASE = ['Salário', 'Férias', '13º salário', 'Renda extra', 'Investimento', 'Dívidas', 'Reserva p/ dívidas', 'Moradia', 'Contas da casa', 'Alimentação', 'Transporte',
  'Educação', 'Saúde', 'Cuidados pessoais', 'Assinaturas', 'Compras', 'Roupas', 'Casa', 'Lazer', 'Cartão de crédito', 'Outros'];
const TITULOS = { mov: 'Movimentações financeiras', prev: 'Previsão e simulador', div: 'Dívidas', backup: 'Backup' };

// Abre no mês atual, mas nunca antes de janeiro de 2027 (quando começa o controle)
const PRIMEIRO_MES = '2027-01';
let mesVisto = mesDe(hoje()) < PRIMEIRO_MES ? PRIMEIRO_MES : mesDe(hoje());
let viewAtual = 'mov';
let filtro = 'todas';
let filtroEnt = 'todas';
let selecionados = new Set();
let editando = null; // { tipo: 'rec' | 'av', id }
let eventosDoMes = [];
let projecao;

const soma = (lista, f = () => true) => lista.filter(f).reduce((s, e) => s + e.valor, 0);
const maiuscula = t => t.charAt(0).toUpperCase() + t.slice(1);

/* ===================== Render principal ===================== */
function render() {
  projecao = projetar();
  eventosDoMes = gerarEventos(mesVisto, mesVisto);
  const chaves = new Set(eventosDoMes.map(e => e.chave));
  selecionados = new Set([...selecionados].filter(k => chaves.has(k)));

  $('hojeLabel').textContent = maiuscula(new Date().toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' }));
  renderResumo();
  renderPeriodo();
  renderTabela();
  renderPrevisao();
  renderInvestimentos();
  renderDividas();
  renderPlanoDividas();
  if (typeof renderRecuperar === 'function') renderRecuperar();
  $('listaCategorias').innerHTML = [...new Set([...CATEGORIAS_BASE, ...estado.recorrentes.map(r => r.categoria), ...estado.avulsos.map(a => a.categoria)])]
    .map(c => `<option value="${esc(c)}">`).join('');
}

function renderResumo() {
  const inp = $('saldoAtual');
  if (document.activeElement !== inp) inp.value = Number(estado.saldo).toFixed(2);
  inp.closest('.resumo-saldo').classList.toggle('negativo', estado.saldo < 0);
  $('saldoInfo').textContent = `Saldo atual · atualizado em ${dataBR(estado.saldoAtualizadoEm)}`;

  const ent = e => e.tipo === 'entrada';
  const sai = e => e.tipo === 'saida';
  const entTotal = soma(eventosDoMes, ent), entOk = soma(eventosDoMes, e => ent(e) && e.pago);
  const saiTotal = soma(eventosDoMes, sai), saiOk = soma(eventosDoMes, e => sai(e) && e.pago);
  const pct = (a, b) => (b ? Math.min(100, a / b * 100) : 0).toFixed(1);
  const fimMes = ultimoDia(mesVisto);
  const saldoFim = saldoNoDia(projecao, fimMes);
  const menor = menorSaldoDepois(projecao, hoje());
  const sobra = entTotal - saiTotal;
  const nm = MESES_CURTOS[Number(mesVisto.slice(5)) - 1].toLowerCase();

  $('barras').innerHTML = `
    <div class="barra-item">
      <div class="topo-barra"><span class="rot">Entradas de ${nm}</span>
        <span class="val"><b>${brl(entOk)}</b> recebido de ${brl(entTotal)}</span></div>
      <div class="trilho"><div class="ent" style="width:${pct(entOk, entTotal)}%"></div></div>
    </div>
    <div class="barra-item">
      <div class="topo-barra"><span class="rot">Despesas de ${nm}</span>
        <span class="val"><b>${brl(saiOk)}</b> pago de ${brl(saiTotal)}</span></div>
      <div class="trilho"><div class="sai" style="width:${pct(saiOk, saiTotal)}%"></div></div>
    </div>
    <div class="linha-saldo">
      <span>Sobra do mês <b class="${sobra < 0 ? 'neg' : ''}">${brl(sobra)}</b></span>
      ${fimMes < hoje() ? '' : `<span>Saldo previsto no fim do mês <b class="${saldoFim < 0 ? 'neg' : ''}">${brl(saldoFim)}</b></span>`}
      <span>Pior momento (12 meses) <b class="${menor.saldo < 0 ? 'neg' : ''}">${brl(menor.saldo)}</b> em ${diaMes(menor.data)}</span>
    </div>`;
}

function renderPeriodo() {
  const [ano, mes] = mesVisto.split('-');
  const atual = mesDe(hoje());
  $('anoLabel').textContent = ano;
  $('meses').innerHTML = MESES_CURTOS.map((m, i) => {
    const ym = `${ano}-${pad(i + 1)}`;
    return `<button data-mes="${ym}" class="${Number(mes) === i + 1 ? 'ativo' : ''} ${ym === atual ? 'atual' : ''}">${m}</button>`;
  }).join('');
}

// Filtros de cada tabela: entradas (o que cai na conta) e contas a pagar (o que sai)
const FILTROS_ENT = {
  todas: e => e.tipo === 'entrada',
  salario: e => e.tipo === 'entrada' && e.categoria === 'Salário',
  // Tudo que entra além do salário normal: férias, 13º, renda extra...
  extras: e => e.tipo === 'entrada' && e.categoria !== 'Salário',
};
const FILTROS = {
  todas: e => e.tipo === 'saida',
  fixas: e => e.tipo === 'saida' && e.origem === 'rec',
  variaveis: e => e.tipo === 'saida' && e.origem === 'av',
  parceladas: e => e.tipo === 'saida' && !!e.parcela,
};
const GRUPOS = {
  ent: { tipo: 'entrada', filtros: FILTROS_ENT, abas: 'abasEnt', corpo: 'corpoEnt', chk: 'chkTodosEnt', rodape: 'rodapeEnt',
    botoes: ['btnReceber', 'btnRemoverEnt'], vazio: 'Nenhuma entrada neste mês. Use <b>+ Nova entrada</b> para lançar.' },
  sai: { tipo: 'saida', filtros: FILTROS, abas: 'abasMov', corpo: 'corpoMov', chk: 'chkTodos', rodape: 'rodapeTabela',
    botoes: ['btnPagar', 'btnRemover'], vazio: 'Nenhuma conta neste mês. Use <b>+ Nova conta</b> para lançar.' },
};
const filtroDe = g => (g === 'ent' ? filtroEnt : filtro);

const SVG_COMENT = '<svg viewBox="0 0 24 24" width="13" height="13" aria-hidden="true"><path fill="currentColor" d="M4 4h16a2 2 0 0 1 2 2v10a2 2 0 0 1-2 2H9l-5 4v-4a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z"/></svg>';
const mesCurto = ym => `${MESES_CURTOS[Number(ym.slice(5)) - 1].toLowerCase()}/${ym.slice(2, 4)}`;

// Selo de parcela
function seloParcela(p) {
  const faltam = p.total - p.atual;
  const ultima = faltam === 0;
  return `<div class="parcela ${ultima ? 'ultima' : ''}" title="Parcela ${p.atual} de ${p.total}${ultima ? ' (última)' : ` · faltam ${faltam} · termina em ${mesCurto(p.fim)}`}">
    <span class="parcela-selo"><b>${p.atual}</b>/${p.total}</span>
    <span class="parcela-trilho"><i style="width:${(p.atual / p.total * 100).toFixed(1)}%"></i></span>
    <span class="parcela-fim">${ultima ? 'última!' : mesCurto(p.fim)}</span>
  </div>`;
}

function linhaMov(e) {
  const i = eventosDoMes.indexOf(e);
  const ent = e.tipo === 'entrada';
  const atrasado = !e.pago && e.data < hoje();
  const saldo = projecao.saldoPorChave[e.chave];
  // variável: mudou só neste mês. Fica só o ícone de calendário; clicando nele aparece o que mudou
  let soMes = '';
  if (e.soEsteMes) {
    const r = e.ref, difs = [];
    if (!r.percentualSobra && Number(r.valor) !== Number(e.valor)) difs.push(`Valor <b>${brl(Number(e.valor))}</b> (nos outros meses: ${brl(Number(r.valor))})`);
    if (r.dia && Number(r.dia) !== Number(e.data.slice(8))) difs.push(`Dia <b>${Number(e.data.slice(8))}</b> (nos outros meses: dia ${r.dia})`);
    soMes = `<button type="button" class="ico-var" data-ver-var title="Variável: mudou só neste mês" aria-label="Ver o que mudou neste mês"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="pointer-events:none"><path fill="currentColor" d="M7 2h2v2h6V2h2v2h2a2 2 0 0 1 2 2v13a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2V2zM5 9v10h14V9H5zm7 2.5a3 3 0 1 1 0 6 3 3 0 0 1 0-6z"/></svg></button>
      <div class="balao-coment balao-var"><b>Variável</b>: mudado só neste mês.${difs.length ? '<br>' + difs.join('<br>') : ''}</div>`;
  }
  const cls = [e.comentario ? 'tem-coment' : '', e.pago ? 'pago' : '', atrasado ? 'atrasado' : '', selecionados.has(e.chave) ? 'selecionado' : ''].join(' ');
  return `<tr class="${cls}">
    <td class="chk"><input type="checkbox" data-sel="${i}" ${selecionados.has(e.chave) ? 'checked' : ''} aria-label="Selecionar"></td>
    <td class="data-venc">${dataBR(e.data)}${mesDe(e.data) !== e.mesRef
      ? `<br><small class="guardado">${ent ? 'caiu antes · guardado p/ ' + MESES_CURTOS[Number(e.mesRef.slice(5)) - 1].toLowerCase()
        : 'gasto em ' + MESES_CURTOS[Number(e.data.slice(5, 7)) - 1].toLowerCase() + ' · saiu das férias'}</small>` : ''}${atrasado
      ? `<br><small>${ent ? 'marque como recebido' : 'atrasado'}</small>` : ''}</td>
    <td class="desc-cel"><small class="data-mob">${dataBR(e.data).slice(0, 5)}${atrasado ? (ent ? ' · a receber' : ' · atrasado') : ''}</small><span class="desc-txt">${esc(e.parcela ? e.nome : e.descricao)}</span><button type="button" class="ico-coment ${e.comentario ? 'tem' : 'sem'}" data-abrir-coment="${i}" title="${e.comentario ? 'Ver comentário' : 'Escrever comentário'}" aria-label="Comentário">${SVG_COMENT}</button>
${soMes}
      <span class="acoes-linha"><button class="acao" data-editar="${i}" title="Editar" aria-label="Editar"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" style="pointer-events:none"><path fill="currentColor" d="M3 17.25V21h3.75L17.8 9.94l-3.75-3.75L3 17.25zm17.7-10.2a1 1 0 0 0 0-1.42l-2.33-2.33a1 1 0 0 0-1.42 0l-1.83 1.83 3.75 3.75 1.83-1.83z"/></svg></button><button class="acao perigo" data-excluir="${i}" title="Excluir" aria-label="Excluir"><svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true"><path fill="currentColor" d="M9 3h6l1 2h4v2H4V5h4l1-2zm-3 6h12l-1 12H7L6 9zm4 2v8h2v-8h-2zm4 0v8h2v-8h-2z"/></svg></button></span>
      ${e.parcela ? seloParcela(e.parcela) : ''}<textarea class="coment-linha" rows="1" data-coment="${i}" placeholder="Escreva um comentário… (Enter salva)">${esc(e.comentario)}</textarea></td>
    <td class="num ${ent ? 'valor-ent' : 'valor-sai'}"><span class="sinal-moeda">${ent ? '+' : '−'} R$</span><input type="number" step="0.01" min="0" value="${e.valor}" data-valor="${i}" title="Muda o valor só deste mês"></td>
    <td><span class="tag-cat ${ent ? 'ent' : ''}">${esc(e.categoria)}</span></td>
    <td><input type="text" class="coment" value="${esc(e.comentario)}" data-coment="${i}" placeholder="Anote algo..."></td>
    <td class="num">${e.pago ? '<span class="dica">já no saldo</span>' : saldo === undefined ? '—' : `<span class="${saldo < 0 ? 'neg' : ''}">${brl(saldo)}</span>`}</td>
    <td class="centro"><button class="pago-btn ${e.pago ? 'sim' : ''}" data-pago="${i}">${e.pago ? (ent ? 'Recebido ✓' : 'Sim ✓') : 'Não'}</button></td>
  </tr>`;
}

function renderGrupo(g) {
  const cfg = GRUPOS[g];
  const f = filtroDe(g);
  document.querySelectorAll(`#${cfg.abas} button`).forEach(b => {
    const n = eventosDoMes.filter(cfg.filtros[b.dataset.filtro]).length;
    b.classList.toggle('ativa', b.dataset.filtro === f);
    b.innerHTML = `${b.textContent.replace(/\d+$/, '').trim()}<span class="cont">${n}</span>`;
  });
  const lista = eventosDoMes.filter(cfg.filtros[f]);
  $(cfg.corpo).innerHTML = lista.length ? lista.map(linhaMov).join('')
    : `<tr><td colspan="8" class="vazio">${cfg.vazio}</td></tr>`;
  $(cfg.chk).checked = lista.length > 0 && lista.every(e => selecionados.has(e.chave));
  const nSel = eventosDoMes.filter(e => e.tipo === cfg.tipo && selecionados.has(e.chave)).length;
  cfg.botoes.forEach(id => { $(id).disabled = nSel === 0; });

  const todos = eventosDoMes.filter(e => e.tipo === cfg.tipo);
  const total = soma(todos), feito = soma(todos, e => e.pago);
  const sel = nSel ? ` · <b>${nSel} selecionado(s)</b>` : '';
  if (g === 'ent') {
    const ano = mesVisto.slice(0, 4);
    const extrasAno = gerarEventos(`${ano}-01`, `${ano}-12`).filter(FILTROS_ENT.extras);
    $(cfg.rodape).innerHTML = `<span>${lista.length} entrada(s)${sel}</span>
      <span>Recebido <b>+${brl(feito)}</b> de <b>+${brl(total)}</b> · Extras em ${ano} <b>+${brl(soma(extrasAno))}</b></span>`;
  } else {
    const parcT = soma(todos, e => !!e.parcela);
    $(cfg.rodape).innerHTML = `<span>${lista.length} conta(s)${sel}</span>
      <span>${parcT ? `Parcelas <b>−${brl(parcT)}</b> · ` : ''}Pago <b>−${brl(feito)}</b> de <b>−${brl(total)}</b> · Falta pagar <b class="${total - feito > 0 ? 'neg' : ''}">−${brl(total - feito)}</b></span>`;
  }
}

function ajustarAltura(t) { t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }

function renderTabela() {
  renderGrupo('ent');
  renderGrupo('sai');
}

/* ===================== Previsão ===================== */
function renderPrevisao() {
  const fimMes = ultimoDia(mesVisto);
  const saldoFim = saldoNoDia(projecao, fimMes);
  const menor = menorSaldoDepois(projecao, hoje());
  const sobra = soma(eventosDoMes, e => e.tipo === 'entrada') - soma(eventosDoMes, e => e.tipo === 'saida');
  const nm = nomeMes(mesVisto);
  const kpi = (rot, val, extra, ruim) => `<div class="kpi ${ruim ? 'ruim' : ''}"><div class="rotulo">${rot}</div><div class="valor">${val}</div><div class="extra">${extra}</div></div>`;
  $('resumoMes').textContent = nm;
  $('kpis').innerHTML = [
    kpi('Saldo atual', brl(estado.saldo), estado.saldo === 0
      ? 'Coloque quanto tem hoje na conta (em Movimentações, no bloco azul)' : `O que tem na conta hoje · atualizado em ${dataBR(estado.saldoAtualizadoEm)}`, estado.saldo < 0),
    kpi(`Sobra de ${nm}`, brl(sobra), 'O que entra no mês menos o que sai no mês', sobra < 0),
    kpi(`Saldo no fim de ${nm}`, fimMes < hoje() ? '—' : brl(saldoFim), fimMes < hoje() ? 'Mês já passou'
      : `Quanto vai ter na conta no último dia · ${saldoFim < 0 ? 'no vermelho' : 'no azul'}`, saldoFim < 0 && fimMes >= hoje()),
    kpi('Pior momento (12 meses)', brl(menor.saldo), `O saldo mais baixo do próximo ano: ${dataBR(menor.data)}${menor.saldo < 0 ? ' · vai faltar dinheiro' : ''}`, menor.saldo < 0),
  ].join('');

  const g = graficoSVG(projecao);
  $('grafico').innerHTML = g.svg;
  $('graficoInfo').innerHTML = g.info + ' <span class="dica-mouse">Passe o mouse no gráfico para ver o saldo de cada dia.</span>';
  ligarDicaSaldo(g.meta);
  renderSimulador();

  $('catMes').textContent = nm;
  const saidas = eventosDoMes.filter(e => e.tipo === 'saida');
  const total = soma(saidas);
  if (!total) { $('categorias').innerHTML = '<p class="dica">Nenhuma despesa neste mês.</p>'; return; }
  const porCat = {};
  for (const e of saidas) porCat[e.categoria] = (porCat[e.categoria] || 0) + e.valor;
  const ordem = Object.entries(porCat).sort((a, b) => b[1] - a[1]);
  $('categorias').innerHTML = ordem.map(([c, v]) => `<div class="cat-linha"><span>${esc(c)}</span>
    <div class="cat-barra"><div style="width:${(v / ordem[0][1] * 100).toFixed(1)}%"></div></div>
    <span class="num">${brl(v)} <small>${Math.round(v / total * 100)}%</small></span></div>`).join('') +
    `<p class="dica">Total de despesas: <b>${brl(total)}</b></p>`;
}

function renderSimulador() {
  const valor = parseFloat($('simValor').value);
  let data = $('simData').value;
  const res = $('simResultado');
  if (!valor || !data) { res.innerHTML = ''; res.className = 'sim-resultado'; $('simAdicionar').hidden = true; return; }
  if (data < hoje()) data = hoje();
  const antes = saldoNoDia(projecao, data);
  const menor = menorSaldoDepois(projecao, data);
  const depois = menor.saldo - valor;
  const ok = depois >= 0;
  res.className = `sim-resultado ${ok ? 'bom' : 'ruim'}`;
  res.innerHTML = `<div class="veredito">${ok ? '<i class="ponto bom"></i>Pode gastar' : '<i class="ponto ruim"></i>Não gaste: você vai ficar no vermelho'}</div>
    Saldo em ${dataBR(data)}, antes do gasto: <b>${brl(antes)}</b><br>
    Momento mais apertado depois disso: <b>${brl(menor.saldo)}</b> em ${dataBR(menor.data)}<br>
    Com esse gasto, ele fica em: <b class="${ok ? '' : 'neg'}">${brl(depois)}</b><br>
    Máximo que dá para gastar nesse dia: <b>${brl(Math.max(0, menor.saldo))}</b>${ok ? '' : `<br>Faltariam <b>${brl(-depois)}</b>.`}`;
  $('simAdicionar').hidden = false;
}

/* ===================== Investimentos ===================== */
const INV_PADRAO = { inicial: 0, anos: 1, tipo: 'cdb100', pct: 100, cdi: 12, taxa: 0.8, unidade: 'mes' };

// Tipos de investimento. Taxas são estimativas: o CDI muda com a Selic (confira no app do banco).
const TIPOS_INV = {
  cdb100: { nome: 'CDB 100% do CDI', pct: 100, ir: true, nota: 'Liquidez diária na maioria dos bancos. Tem garantia do FGC' },
  cdb110: { nome: 'CDB 110% do CDI', pct: 110, ir: true, nota: 'Comum em bancos digitais; às vezes o dinheiro fica preso até o vencimento' },
  lci: { nome: 'LCI / LCA', pct: 90, ir: false, nota: 'Sem imposto de renda, mas costuma ter carência (prazo mínimo)' },
  selic: { nome: 'Tesouro Selic', pct: 100, ir: true, nota: 'Título do governo: o mais seguro. Bom para reserva de emergência' },
  poup: { nome: 'Poupança', mensal: 0.6, ir: false, nota: 'Cerca de 0,5% ao mês + TR. Rende menos que um CDB 100%' },
  custom: { nome: 'Outro', ir: false, nota: 'Digite a taxa já sem imposto' },
};
// Imposto de renda médio para o prazo (a alíquota cai de 22,5% para 15% quanto mais tempo o dinheiro fica)
const irDoPrazo = anos => (anos >= 5 ? 0.15 : anos >= 2 ? 0.175 : 0.2);

// Taxa ao mês, já sem imposto, de um tipo de investimento
function taxaInv(cfg, tipo = cfg.tipo) {
  const t = TIPOS_INV[tipo] || TIPOS_INV.custom;
  let mes;
  if (tipo === 'custom') {
    const v = Number(cfg.taxa || 0) / 100;
    mes = cfg.unidade === 'mes' ? v : Math.pow(1 + v, 1 / 12) - 1;
  } else if (t.mensal) {
    mes = t.mensal / 100;
  } else {
    const pct = tipo === cfg.tipo ? Number(cfg.pct ?? t.pct) : t.pct;
    const bruto = Number(cfg.cdi || 0) / 100 * pct / 100;
    const liquido = t.ir ? bruto * (1 - irDoPrazo(cfg.anos)) : bruto;
    mes = Math.pow(1 + liquido, 1 / 12) - 1;
  }
  return { mes, ano: Math.pow(1 + mes, 12) - 1, tipo: t };
}
const pctBR = (v, casas = 2) => (v * 100).toLocaleString('pt-BR', { minimumFractionDigits: casas, maximumFractionDigits: casas }) + '%';
// Configurações guardadas no próprio estado: completa o que falta sem trocar o objeto (senão mudanças se perdem)
function configCom(chave, padrao) {
  const cfg = (estado[chave] = estado[chave] || {});
  for (const [k, v] of Object.entries(padrao)) if (cfg[k] === undefined) cfg[k] = JSON.parse(JSON.stringify(v));
  return cfg;
}
const cfgInv = () => configCom('investimento', INV_PADRAO);
const ehInvestimento = e => e.tipo === 'saida' && e.categoria === 'Investimento';

// Simula o investimento mês a mês: rende sobre o que já tinha e depois entra o depósito do mês
function simularInvestimento(meses, extra = 0, extraDe = null, tipo = null) {
  const cfg = cfgInv();
  const i = taxaInv(cfg, tipo || cfg.tipo).mes;
  const ini = PRIMEIRO_MES, fim = somaMeses(ini, meses - 1);
  const aporte = {}, lazer = {};
  for (const e of gerarEventos(ini, fim)) {
    if (ehInvestimento(e)) aporte[e.mesRef] = (aporte[e.mesRef] || 0) + e.valor;
    if (e.ref && e.ref.percentualSobra) lazer[e.mesRef] = e.valor;
  }
  let total = Number(cfg.inicial || 0), depositado = total;
  const linhas = [];
  for (let ym = ini; ym <= fim; ym = somaMeses(ym, 1)) {
    const rend = total * i;
    const ap = (aporte[ym] || 0) + (extra && ym >= extraDe ? extra : 0);
    total += rend + ap; depositado += ap;
    linhas.push({ ym, ap, rendMes: rend, depositado, total, lazer: lazer[ym] });
  }
  return linhas;
}

function graficoInvSVG(base, comExtra) {
  const W = 900, H = 230, ml = 78, mr = 16, mt = 14, mb = 28;
  const n = base.length;
  const yMax = Math.max(100, ...base.map(l => l.total), ...(comExtra || []).map(l => l.total)) * 1.08;
  const X = k => ml + (n === 1 ? 0 : k / (n - 1)) * (W - ml - mr);
  const Y = v => mt + (yMax - v) / yMax * (H - mt - mb);
  const linha = (ls, campo) => ls.map((l, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)},${Y(l[campo]).toFixed(1)}`).join(' ');
  const passo = n <= 12 ? 1 : n <= 24 ? 3 : 6;
  let marcas = '';
  base.forEach((l, k) => {
    if (k % passo) return;
    const [y, m] = l.ym.split('-');
    marcas += `<line x1="${X(k)}" x2="${X(k)}" y1="${mt}" y2="${H - mb}" stroke="#ecdcbc"/>
      <text x="${X(k)}" y="${H - 9}" font-size="11" fill="#5b6f7d" text-anchor="middle">${MESES_CURTOS[m - 1].toLowerCase()}${m === '01' || k === 0 ? '/' + y.slice(2) : ''}</text>`;
  });
  const eixo = [yMax / 1.08, yMax / 2.16, 0].map(v =>
    `<text x="${ml - 8}" y="${Y(v) + 4}" font-size="11" fill="#5b6f7d" text-anchor="end">${brl(v).replace(/,\d\d$/, '')}</text>`).join('');
  const ult = base[n - 1];
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Previsão do investimento">
    <defs><linearGradient id="gradInv" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#003049" stop-opacity=".28"/><stop offset="1" stop-color="#003049" stop-opacity="0"/></linearGradient></defs>
    ${marcas}${eixo}
    <path d="${linha(base, 'total')} L${X(n - 1)},${Y(0)} L${X(0)},${Y(0)} Z" fill="url(#gradInv)"/>
    ${comExtra ? `<path d="${linha(comExtra, 'total')}" fill="none" stroke="#C1121F" stroke-width="2.5" stroke-dasharray="7 4"/>` : ''}
    <path d="${linha(base, 'depositado')}" fill="none" stroke="#669BBC" stroke-width="2" stroke-dasharray="4 4"/>
    <path d="${linha(base, 'total')}" fill="none" stroke="#003049" stroke-width="2.8" stroke-linejoin="round"/>
    <circle cx="${X(n - 1)}" cy="${Y(ult.total)}" r="4.5" fill="#003049"/>
    <text x="${X(n - 1) - 10}" y="${Y(ult.total) - 12}" font-size="13" font-weight="700" fill="#003049" text-anchor="end" stroke="#fffaf0" stroke-width="5" paint-order="stroke">${brl(ult.total)}</text>
    <g class="mira" visibility="hidden">
      <line class="mira-linha" y1="${mt}" y2="${H - mb}" stroke="#003049" stroke-width="1" stroke-dasharray="3 3"/>
      ${comExtra ? '<circle class="mira-extra" r="4.5" fill="#fff" stroke="#C1121F" stroke-width="2.5"/>' : ''}
      <circle class="mira-dep" r="4" fill="#fff" stroke="#669BBC" stroke-width="2"/>
      <circle class="mira-ponto" r="5" fill="#fff" stroke="#003049" stroke-width="2.5"/>
    </g>
  </svg>`;
  return { svg, meta: { W, H, ml, mr, n, X, Y, base, comExtra } };
}

/* ===================== Dica ao passar o mouse nos gráficos ===================== */
// Prepara a caixinha de dica e a mira de um gráfico; "calcular" recebe a posição x (no desenho) e devolve o que mostrar
function ligarDica(box, meta, calcular) {
  const svg = box.querySelector('svg');
  const tip = document.createElement('div');
  tip.className = 'dica-grafico';
  tip.hidden = true;
  box.append(tip);
  const mira = svg.querySelector('.mira');
  const esconder = () => { tip.hidden = true; mira.setAttribute('visibility', 'hidden'); };
  const mover = ev => {
    const r = svg.getBoundingClientRect();
    const vx = (ev.clientX - r.left) / r.width * meta.W;
    if (vx < meta.ml - 12 || vx > meta.W - meta.mr + 12) return esconder();
    const alvo = calcular(Math.max(meta.ml, Math.min(meta.W - meta.mr, vx)), r.width / meta.W);
    if (!alvo) return esconder();
    mira.setAttribute('visibility', 'visible');
    mira.querySelector('.mira-linha').setAttribute('x1', alvo.x);
    mira.querySelector('.mira-linha').setAttribute('x2', alvo.x);
    for (const [cls, y] of Object.entries(alvo.pontos)) {
      const c = mira.querySelector(cls);
      if (c) { c.setAttribute('cx', alvo.x); c.setAttribute('cy', y); }
    }
    tip.innerHTML = alvo.html;
    tip.hidden = false;
    const esc = r.width / meta.W;
    const b = box.getBoundingClientRect();
    const px = r.left - b.left + alvo.x * esc, py = r.top - b.top + alvo.pontos['.mira-ponto'] * esc;
    const direita = alvo.x > meta.W * 0.62;
    tip.style.left = `${direita ? px - tip.offsetWidth - 14 : px + 14}px`;
    tip.style.top = `${Math.max(4, Math.min(box.clientHeight - tip.offsetHeight - 4, py - tip.offsetHeight / 2))}px`;
  };
  svg.addEventListener('pointermove', mover);
  svg.addEventListener('pointerdown', mover);
  svg.addEventListener('pointerleave', esconder);
}

const diaSemana = d => maiuscula(new Date(`${d}T12:00:00`).toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', ''));

function ligarDicaSaldo(meta) {
  ligarDica($('grafico'), meta, (vx, escala) => {
    const largura = meta.W - meta.ml - meta.mr;
    const dn = meta.x0 + (vx - meta.ml) / largura * (meta.x1 - meta.x0);
    const pxPorDia = largura / (meta.x1 - meta.x0) * escala;
    // gruda no dia com lançamento mais próximo (até 14px na tela); senão mostra o dia sob o mouse
    let alvo = null, melhor = Infinity;
    for (const d of meta.dias) {
      if (!d.eventos.length) continue;
      const dist = Math.abs(diaNum(d.data) - dn) * pxPorDia;
      if (dist < melhor) { melhor = dist; alvo = d; }
    }
    let data, saldo, eventos = [], antes = null;
    if (alvo && melhor <= 14) {
      ({ data, saldo, eventos } = alvo);
      const k = meta.dias.indexOf(alvo);
      antes = k > 0 ? meta.dias[k - 1].saldo : alvo.inicio;
    } else {
      data = diaParaData(Math.round(dn));
      if (data > meta.fim) data = meta.fim;
      const ant = [...meta.dias].reverse().find(d => d.data <= data) || meta.dias[0];
      saldo = ant.saldo;
    }
    const linhas = eventos.slice(0, 7).map(e => `<li class="${e.tipo === 'entrada' ? 'ent' : 'sai'}"><span>${esc(e.parcela ? `${e.nome} (${e.parcela.atual}/${e.parcela.total})` : e.descricao)}</span>
      <b>${e.tipo === 'entrada' ? '+' : '−'}${brl(e.valor)}</b></li>`).join('') + (eventos.length > 7 ? `<li class="mais">+ ${eventos.length - 7} outros</li>` : '');
    const hojeTxt = data === hoje() ? ' · hoje' : '';
    return {
      x: meta.X(data), pontos: { '.mira-ponto': meta.Y(saldo) },
      html: `<div class="dg-data">${diaSemana(data)}, ${dataBR(data)}${hojeTxt}</div>
        <div class="dg-valor ${saldo < 0 ? 'neg' : ''}">${brl(saldo)}</div>
        <div class="dg-rotulo">${eventos.length ? 'saldo no fim do dia' : 'saldo neste dia · sem lançamentos'}</div>
        ${eventos.length ? `<ul>${linhas}</ul>${antes !== null ? `<div class="dg-antes">Antes: ${brl(antes)}</div>` : ''}` : ''}
        ${saldo < 0 ? '<div class="dg-alerta">No vermelho</div>' : ''}`,
    };
  });
}

function ligarDicaInv(meta) {
  ligarDica($('graficoInv'), meta, vx => {
    const k = Math.round((vx - meta.ml) / (meta.W - meta.ml - meta.mr) * (meta.n - 1));
    const l = meta.base[Math.max(0, Math.min(meta.n - 1, k))], idx = meta.base.indexOf(l);
    const e = meta.comExtra && meta.comExtra[idx];
    return {
      x: meta.X(idx), pontos: { '.mira-ponto': meta.Y(l.total), '.mira-dep': meta.Y(l.depositado), ...(e ? { '.mira-extra': meta.Y(e.total) } : {}) },
      html: `<div class="dg-data">${maiuscula(nomeMes(l.ym))}</div>
        <div class="dg-valor">${brl(l.total)}</div>
        <div class="dg-rotulo">total estimado</div>
        <ul>
          <li class="sai"><span>Depósito do mês</span><b>${brl(l.ap)}</b></li>
          <li class="ent"><span>Rendeu no mês</span><b>+${brl(l.rendMes)}</b></li>
          <li><span>Você já depositou</span><b>${brl(l.depositado)}</b></li>
          <li class="ent"><span>Rendimento acumulado</span><b>+${brl(l.total - l.depositado)}</b></li>
          ${e ? `<li class="extra"><span>Com o valor a mais</span><b>${brl(e.total)}</b></li>` : ''}
        </ul>`,
    };
  });
}

function renderInvestimentos() {
  const cfg = cfgInv();
  if (document.activeElement !== $('invInicial')) $('invInicial').value = cfg.inicial || '';
  if (cfg.taxaAA !== undefined) { cfg.taxa = Math.round((Math.pow(1 + cfg.taxaAA / 100, 1 / 12) - 1) * 10000) / 100; cfg.unidade = 'mes'; delete cfg.taxaAA; } // dado antigo (taxa ao ano)
  const tx = taxaInv(cfg);
  $('invTipo').value = cfg.tipo;
  for (const [id, v] of [['invPct', cfg.pct], ['invCDI', cfg.cdi], ['invTaxa', cfg.taxa]]) if (document.activeElement !== $(id)) $(id).value = v;
  const custom = cfg.tipo === 'custom', cdi = !custom && !tx.tipo.mensal;
  document.querySelectorAll('.so-cdi').forEach(el => { el.hidden = !cdi; });
  document.querySelectorAll('.so-custom').forEach(el => { el.hidden = !custom; });
  document.querySelectorAll('#invUnidade button').forEach(b => b.classList.toggle('ativo', b.dataset.u === cfg.unidade));
  $('invTaxaInfo').innerHTML = `<b>≈ ${pctBR(tx.mes)} ao mês</b> · ${pctBR(tx.ano)} ao ano, ${tx.tipo.ir ? `já sem o imposto de renda (${pctBR(irDoPrazo(cfg.anos), 1)} para ${cfg.anos} ano${cfg.anos > 1 ? 's' : ''})` : 'sem imposto de renda'}<br><small>${tx.tipo.nota}</small>`;
  document.querySelectorAll('#invPrazo button').forEach(b => b.classList.toggle('ativo', Number(b.dataset.anos) === cfg.anos));
  if (!$('invExtraDe').value) $('invExtraDe').value = mesDe(hoje()) < PRIMEIRO_MES ? PRIMEIRO_MES : mesDe(hoje());

  const meses = cfg.anos * 12;
  const base = simularInvestimento(Math.max(meses, 12));
  const ano = mesVisto.slice(0, 4);
  const doAno = base.filter(l => l.ym.startsWith(ano));
  const fimAno = doAno[doAno.length - 1] || base[11];
  const todosInv = gerarEventos(PRIMEIRO_MES, mesDe(hoje()) < PRIMEIRO_MES ? PRIMEIRO_MES : mesDe(hoje())).filter(ehInvestimento);
  const guardado = Number(cfg.inicial || 0) + soma(todosInv, e => e.pago);
  const noPrazo = base[meses - 1];
  // 4º cartão: o prazo escolhido; se for 1 ano (igual ao fim do ano), mostra 5 anos para dar perspectiva
  const anosKpi = cfg.anos === 1 ? 5 : cfg.anos;
  const kpiPrazo = anosKpi === cfg.anos ? noPrazo : simularInvestimento(anosKpi * 12)[anosKpi * 12 - 1];
  const kpi = (rot, val, extra) => `<div class="kpi inv"><div class="rotulo">${rot}</div><div class="valor">${val}</div><div class="extra">${extra}</div></div>`;
  $('kpisInv').innerHTML = [
    kpi('Já guardado', brl(guardado), 'Depósitos marcados como pagos + o que você já tinha'),
    kpi(`Depósitos em ${ano}`, brl(soma(doAno.map(l => ({ valor: l.ap })))), `Média de ${brl(soma(doAno.map(l => ({ valor: l.ap }))) / (doAno.length || 1))} por mês`),
    kpi(`Total em dez/${ano.slice(2)}`, brl(fimAno.total), `Com ${brl(fimAno.total - fimAno.depositado)} de rendimento`),
    kpi(`Em ${anosKpi} anos (${mesCurto(kpiPrazo.ym)})`, brl(kpiPrazo.total), `Você deposita ${brl(kpiPrazo.depositado)} · ${brl(kpiPrazo.total - kpiPrazo.depositado)} é rendimento`),
  ].join('');

  // simulação de valor a mais
  const extra = parseFloat($('invExtra').value) || 0;
  const extraDe = $('invExtraDe').value;
  const comExtra = extra > 0 && extraDe ? simularInvestimento(meses, extra, extraDe) : null;
  const gi = graficoInvSVG(base.slice(0, meses), comExtra);
  $('graficoInv').innerHTML = gi.svg;
  ligarDicaInv(gi.meta);
  $('legExtra').hidden = !comExtra;
  $('graficoInvInfo').innerHTML = `<i class="ponto bom"></i>Em <b>${cfg.anos} ano${cfg.anos > 1 ? 's' : ''}</b> você deposita <b>${brl(noPrazo.depositado)}</b> e, num <b>${tx.tipo.nome}${custom ? ` (${pctBR(tx.mes)} ao mês)` : ''}</b>, chega a <b>${brl(noPrazo.total)}</b>. ` +
    `Depois de ${mesCurto(base[base.length - 1].ym)} o sistema repete o último valor mensal do Investimento.`;
  const res = $('invExtraRes');
  if (comExtra) {
    const fimE = comExtra[meses - 1];
    const lazeres = comExtra.filter(l => l.ym >= extraDe && l.lazer !== undefined).map(l => l.lazer);
    const menorLazer = lazeres.length ? Math.min(...lazeres) : null;
    const falta = menorLazer !== null && extra * 0.9 > menorLazer;
    res.className = `sim-resultado ${falta ? 'ruim' : 'bom'}`;
    res.innerHTML = `<div class="veredito">${falta ? '<i class="ponto ruim"></i>Em algum mês não sobra lazer para isso' : `<i class="ponto bom"></i>+ ${brl(fimE.total - noPrazo.total)} em ${cfg.anos} ano${cfg.anos > 1 ? 's' : ''}`}</div>
      Investindo <b>${brl(extra)} a mais</b> por mês a partir de ${mesCurto(extraDe)}, em ${mesCurto(noPrazo.ym)} você teria <b>${brl(fimE.total)}</b> (em vez de ${brl(noPrazo.total)}).<br>
      Seu lazer cairia uns <b>${brl(extra * 0.9)}</b> por mês e a folga uns ${brl(extra * 0.1)}${menorLazer !== null ? ` · o menor lazer previsto nesse período é ${brl(menorLazer)}` : ''}.`;
  } else { res.className = 'sim-resultado'; res.innerHTML = ''; }

  // comparação entre os tipos no prazo escolhido
  $('invCompPrazo').textContent = `· em ${cfg.anos} ano${cfg.anos > 1 ? 's' : ''}`;
  const linhasTipos = Object.keys(TIPOS_INV).filter(t => t !== 'custom' || cfg.tipo === 'custom').map(t => {
    const r = simularInvestimento(meses, 0, null, t)[meses - 1];
    return { t, r, tx: taxaInv(cfg, t) };
  }).sort((a, b) => b.r.total - a.r.total);
  const melhor = linhasTipos[0].r.total;
  $('tabelaTipos').innerHTML = `<thead><tr><th>Tipo</th><th class="num">Ao mês</th><th class="num">Ao ano</th><th class="num">Total</th></tr></thead><tbody>` +
    linhasTipos.map(({ t, r, tx: x }) => `<tr data-tipo="${t}" class="${t === cfg.tipo ? 'selecionado' : ''}" title="${esc(x.tipo.nota)}">
      <td>${t === cfg.tipo ? '● ' : ''}${esc(t === 'custom' ? 'Outro (sua taxa)' : x.tipo.nome)}${x.tipo.ir ? '' : ' <small class="isento">sem IR</small>'}</td>
      <td class="num">${pctBR(x.mes)}</td><td class="num">${pctBR(x.ano, 1)}</td>
      <td class="num"><b>${brl(r.total)}</b>${r.total < melhor ? `<br><small class="dica">−${brl(melhor - r.total)}</small>` : ''}</td></tr>`).join('') + '</tbody>';

  $('invTabAno').textContent = `· ${ano}`;
  $('tabelaInv').innerHTML = `<thead><tr><th>Mês</th><th class="num">Depósito</th><th class="num">Rendeu</th><th class="num">Total estimado</th></tr></thead><tbody>` +
    doAno.map(l => `<tr class="${l.ym === mesVisto ? 'selecionado' : ''}"><td>${maiuscula(nomeMes(l.ym).split(' ')[0])}</td><td class="num">${brl(l.ap)}</td>
      <td class="num valor-ent">+${brl(l.rendMes)}</td><td class="num"><b>${brl(l.total)}</b></td></tr>`).join('') + '</tbody>';
}

$('invInicial').addEventListener('change', e => { cfgInv().inicial = Math.max(0, parseFloat(e.target.value) || 0); salvar(); });
$('invTaxa').addEventListener('change', e => { cfgInv().taxa = Math.max(0, parseFloat(e.target.value) || 0); salvar(); });
$('invPct').addEventListener('change', e => { cfgInv().pct = Math.max(0, parseFloat(e.target.value) || 0); salvar(); });
$('invCDI').addEventListener('change', e => { cfgInv().cdi = Math.max(0, parseFloat(e.target.value) || 0); salvar(); });
function escolherTipoInv(tipo) {
  const cfg = cfgInv();
  cfg.tipo = tipo;
  if (TIPOS_INV[tipo].pct) cfg.pct = TIPOS_INV[tipo].pct;
  salvar();
}
$('invTipo').addEventListener('change', e => escolherTipoInv(e.target.value));
$('invUnidade').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b) return;
  const cfg = cfgInv();
  if (b.dataset.u === cfg.unidade) return;
  // converte a taxa digitada para a nova unidade, para o rendimento continuar o mesmo
  const v = Number(cfg.taxa || 0) / 100;
  cfg.taxa = Math.round((b.dataset.u === 'mes' ? Math.pow(1 + v, 1 / 12) - 1 : Math.pow(1 + v, 12) - 1) * 10000) / 100;
  cfg.unidade = b.dataset.u;
  salvar();
});
$('tabelaTipos').addEventListener('click', e => {
  const tr = e.target.closest('tr[data-tipo]');
  if (tr) escolherTipoInv(tr.dataset.tipo);
});
$('invPrazo').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (b) { cfgInv().anos = Number(b.dataset.anos); salvar(); }
});
['invExtra', 'invExtraDe'].forEach(id => $(id).addEventListener('input', renderInvestimentos));

/* ===================== Plano para sair das dívidas ===================== */
const PLANO_PADRAO = { lazerMin: 400, ordem: [], modo: {} };
const cfgPlano = () => configCom('planoDividas', PLANO_PADRAO);
let ultimoMovido = null; // dívida que acabou de mudar de posição (para destacar)

// Fila das dívidas em aberto: a ordem salva; as novas entram pela regra
// (baratas primeiro, depois negativadas, depois as de maior desconto)
function filaDoPlano() {
  const cfg = cfgPlano();
  const abertas = dividas().filter(d => d.forma === 'aberta');
  const desconto = d => (d.original ? 1 - (d.oferta || d.original) / d.original : 0);
  const grupo = d => ((d.oferta || d.original) < 300 ? 0 : d.negativada ? 1 : 2);
  const regra = (a, b) => grupo(a) - grupo(b) || desconto(b) - desconto(a);
  const salvas = cfg.ordem.map(id => abertas.find(d => d.id === id)).filter(Boolean);
  const novas = abertas.filter(d => !cfg.ordem.includes(d.id)).sort(regra);
  return [...salvas, ...novas];
}

function simularPlano(modoForcado) {
  const cfg = cfgPlano();
  const fila = filaDoPlano();
  const modo = d => (modoForcado && modoForcado[d.id]) || cfg.modo[d.id] || 'avista';
  const inicio = mesDe(hoje()) < PRIMEIRO_MES ? PRIMEIRO_MES : mesDe(hoje());
  const reservaLazer = Number(cfg.lazerMin || 0) / LAZER_PCT; // sobra que precisa ficar para dar esse lazer
  const avista = fila.filter(d => !(modo(d) === 'parcelado' && d.parcelamento));
  const parceladas = fila.filter(d => modo(d) === 'parcelado' && d.parcelamento)
    .map(d => ({ d, valor: arred(d.parcelamento.total / d.parcelamento.parcelas), faltam: d.parcelamento.parcelas }));
  let fundo = 0, k = 0;
  const meses = [], pagamentos = {};
  for (let ym = inicio, i = 0; i < 48; ym = somaMeses(ym, 1), i++) {
    const evs = gerarEventos(ym, ym);
    const ent = soma(evs.filter(e => e.tipo === 'entrada'));
    const sai = soma(evs.filter(e => e.tipo === 'saida' && !(e.ref && (e.ref.percentualSobra || e.ref.plano === 'dividas'))));
    const sobra = ent - sai;
    const lazerAntes = Math.max(0, sobra * LAZER_PCT);
    // parcelas dos acordos parcelados saem primeiro
    let parcelas = 0;
    const pagos = [];
    for (const p of parceladas) if (p.faltam > 0) {
      parcelas += p.valor; p.faltam--;
      if (p.faltam === p.d.parcelamento.parcelas - 1) pagos.push({ d: p.d, valor: p.valor, tipo: 'acordo' });
      if (p.faltam === 0) pagos.push({ d: p.d, valor: p.valor, tipo: 'ultima' });
    }
    const faltaAvista = avista.slice(k).reduce((t, d) => t + Number(d.oferta || d.original), 0);
    const disponivel = Math.max(0, sobra - parcelas - reservaLazer);
    const guardou = arred(Math.min(disponivel, Math.max(0, faltaAvista - fundo)));
    fundo += guardou;
    while (k < avista.length && fundo + 0.005 >= Number(avista[k].oferta || avista[k].original)) {
      const v = Number(avista[k].oferta || avista[k].original);
      fundo -= v; pagos.push({ d: avista[k], valor: v, tipo: 'avista' }); pagamentos[avista[k].id] = ym; k++;
    }
    for (const p of parceladas) if (!pagamentos[p.d.id]) pagamentos[p.d.id] = ym; // nome limpo ao fechar o acordo
    const restoParc = parceladas.reduce((t, p) => t + p.valor * p.faltam, 0);
    const falta = avista.slice(k).reduce((t, d) => t + Number(d.oferta || d.original), 0) + restoParc;
    meses.push({ ym, sobra, lazerAntes, lazer: Math.max(0, (sobra - parcelas - guardou) * LAZER_PCT), parcelas, guardou, fundo: arred(fundo), pagos, falta });
    if (k >= avista.length && parceladas.every(p => p.faltam === 0)) break;
  }
  const fim = meses[meses.length - 1];
  const quitou = k >= avista.length && parceladas.every(p => p.faltam === 0);
  const negs = fila.filter(d => d.negativada);
  const limpo = negs.length && negs.every(d => pagamentos[d.id]) ? negs.map(d => pagamentos[d.id]).sort().pop() : null;
  const totalPago = avista.reduce((t, d) => t + Number(d.oferta || d.original), 0) + parceladas.reduce((t, p) => t + p.d.parcelamento.total, 0);
  const original = fila.reduce((t, d) => t + Number(d.original || 0), 0);
  const lazeres = meses.map(m => m.lazer);
  return { fila, meses, quitou, fimYm: quitou ? fim.ym : null, limpo, totalPago, original, pagamentos,
    lazerMedio: lazeres.reduce((a, b) => a + b, 0) / (lazeres.length || 1), sobraFinal: fim.fundo, modo };
}

function graficoPlanoSVG(meses) {
  const W = 900, H = 230, ml = 78, mr = 16, mt = 16, mb = 28;
  const n = meses.length;
  const yMax = Math.max(100, ...meses.map(m => Math.max(m.fundo + soma(m.pagos.map(p => ({ valor: p.valor }))), m.falta))) * 1.1;
  const passo = (W - ml - mr) / n;
  const X = k => ml + passo * (k + 0.5);
  const Y = v => mt + (yMax - v) / yMax * (H - mt - mb);
  let barras = '', marcas = '';
  meses.forEach((m, k) => {
    const pagoNoMes = soma(m.pagos.filter(p => p.tipo === 'avista').map(p => ({ valor: p.valor })));
    const topo = m.fundo + pagoNoMes; // quanto tinha separado antes de pagar
    const larg = Math.min(46, passo * 0.62);
    barras += `<rect x="${X(k) - larg / 2}" y="${Y(topo)}" width="${larg}" height="${Y(0) - Y(topo)}" rx="4" fill="${pagoNoMes ? '#C1121F' : '#669BBC'}" opacity="${pagoNoMes ? '.85' : '.75'}"/>`;
    if (pagoNoMes) barras += `<text x="${X(k)}" y="${Y(topo) - 6}" font-size="11" font-weight="700" fill="#780000" text-anchor="middle">pagou</text>`;
    const [y, mm] = m.ym.split('-');
    marcas += `<text x="${X(k)}" y="${H - 9}" font-size="11" fill="#5b6f7d" text-anchor="middle">${MESES_CURTOS[mm - 1].toLowerCase()}${mm === '01' || k === 0 ? '/' + y.slice(2) : ''}</text>`;
  });
  const linha = meses.map((m, k) => `${k ? 'L' : 'M'}${X(k).toFixed(1)},${Y(m.falta).toFixed(1)}`).join(' ');
  const eixo = [yMax / 1.1, yMax / 2.2, 0].map(v =>
    `<text x="${ml - 8}" y="${Y(v) + 4}" font-size="11" fill="#5b6f7d" text-anchor="end">${brl(v).replace(/,\d\d$/, '')}</text>
     <line x1="${ml}" x2="${W - mr}" y1="${Y(v)}" y2="${Y(v)}" stroke="#ecdcbc"/>`).join('');
  const svg = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="Plano para sair das dívidas">
    ${eixo}${barras}${marcas}
    <path d="${linha}" fill="none" stroke="#780000" stroke-width="2.5" stroke-linejoin="round"/>
    ${meses.map((m, k) => `<circle cx="${X(k)}" cy="${Y(m.falta)}" r="3" fill="#780000"/>`).join('')}
    <g class="mira" visibility="hidden">
      <line class="mira-linha" y1="${mt}" y2="${H - mb}" stroke="#003049" stroke-width="1" stroke-dasharray="3 3"/>
      <circle class="mira-ponto" r="5" fill="#fff" stroke="#780000" stroke-width="2.5"/>
    </g>
  </svg>`;
  return { svg, meta: { W, H, ml, mr, n, X, Y, meses, passo } };
}

function renderPlanoDividas() {
  const cfg = cfgPlano();
  if (document.activeElement !== $('planoLazer')) $('planoLazer').value = cfg.lazerMin;
  const p = simularPlano();
  const lancado = estado.avulsos.some(a => a.plano === 'dividas');
  const mudou = lancado && cfg.lancado && cfg.lancado.assinatura !== assinaturaPlano(p);
  $('planoLancar').className = `plano-lancar ${lancado ? (mudou ? 'mudou' : 'ok') : ''}`;
  $('planoStatus').innerHTML = !lancado ? 'O plano ainda é só uma simulação: nada foi lançado nas suas contas.'
    : mudou ? '<b>O plano mudou</b> desde que foi lançado. Clique em atualizar para as Movimentações acompanharem.'
    : `<b>✓ Plano lançado nas Movimentações</b>${cfg.lancado ? ` em ${dataBR(cfg.lancado.em)}` : ''}: um item “Separar para as dívidas” por mês.`;
  $('btnLancarPlano').textContent = lancado ? 'Atualizar nas Movimentações' : 'Lançar nas Movimentações';
  $('btnLancarPlano').hidden = lancado && !mudou;
  $('btnTirarPlano').hidden = !lancado;
  if (!p.fila.length) {
    $('planoFila').innerHTML = '<li class="dica">Nenhuma dívida em aberto. Cadastre suas dívidas na lista acima.</li>';
    $('planoKpis').innerHTML = ''; $('planoMarcos').innerHTML = ''; $('graficoPlano').innerHTML = ''; $('tabelaPlano').innerHTML = '';
    return;
  }
  $('planoFila').innerHTML = p.fila.map((d, i) => {
    const desc = d.original ? Math.round((1 - (d.oferta || d.original) / d.original) * 100) : 0;
    const parc = d.parcelamento;
    return `<li data-id="${d.id}" class="${d.id === ultimoMovido ? 'movido' : ''}">
      <div class="fila-info"><b>${esc(d.nome)}</b>${d.negativada ? '<span class="selo-neg">Negativada</span>' : ''}
        <small>${p.modo(d) === 'parcelado' && parc ? `${parc.parcelas}x de ${brl(parc.total / parc.parcelas)} = ${brl(parc.total)}` : `${brl(d.oferta || d.original)} à vista${desc ? ` · −${desc}%` : ''}`}
        · ${p.pagamentos[d.id] ? `${p.modo(d) === 'parcelado' ? 'acordo em' : 'paga em'} <b>${mesCurto(p.pagamentos[d.id])}</b>` : 'fora do prazo'}</small>
        ${parc ? `<div class="seg mini" data-modo="${d.id}"><button type="button" data-v="avista" class="${p.modo(d) !== 'parcelado' ? 'ativo' : ''}">À vista</button><button type="button" data-v="parcelado" class="${p.modo(d) === 'parcelado' ? 'ativo' : ''}">Parcelado</button></div>` : ''}
      </div>
      <div class="fila-setas"><button type="button" data-sobe="${i}" ${i === 0 ? 'disabled' : ''} title="Pagar antes">↑</button><button type="button" data-desce="${i}" ${i === p.fila.length - 1 ? 'disabled' : ''} title="Pagar depois">↓</button></div>
    </li>`;
  }).join('');

  // comparação: o que muda se as parceláveis forem para o outro modo
  const parceláveis = p.fila.filter(d => d.parcelamento);
  let comparacao = '';
  if (parceláveis.length) {
    const outro = Object.fromEntries(parceláveis.map(d => [d.id, p.modo(d) === 'parcelado' ? 'avista' : 'parcelado']));
    const q = simularPlano(outro);
    const dif = q.totalPago - p.totalPago;
    comparacao = `<div class="comparacao"><b>Se ${parceláveis.map(d => esc(d.nome.split(' ')[0])).join(', ')} for${parceláveis.length > 1 ? 'em' : ''} ${outro[parceláveis[0].id] === 'parcelado' ? 'parcelado' : 'à vista'}:</b>
      nome limpo em ${q.limpo ? mesCurto(q.limpo) : '—'}, livre das dívidas em ${q.fimYm ? mesCurto(q.fimYm) : '—'},
      você pagaria <b class="${dif > 0 ? 'neg' : ''}">${dif > 0 ? '+' : '−'}${brl(Math.abs(dif))}</b> ${dif > 0 ? 'a mais' : 'a menos'} no total.</div>`;
  }
  const kpi = (rot, val, extra, cls = '') => `<div class="kpi ${cls}"><div class="rotulo">${rot}</div><div class="valor">${val}</div><div class="extra">${extra}</div></div>`;
  $('planoKpis').innerHTML = [
    kpi('Nome limpo em', p.limpo ? maiuscula(nomeMes(p.limpo)) : '—', 'Quando a última dívida negativada é paga (ou o acordo é fechado)', 'inv'),
    kpi('Livre das dívidas em', p.fimYm ? maiuscula(nomeMes(p.fimYm)) : 'Mais de 4 anos', p.fimYm ? `Sobram ${brl(p.sobraFinal)} separados no fim` : 'Diminua o lazer mínimo', p.fimYm ? 'inv' : 'ruim'),
    kpi('Você paga no total', brl(p.totalPago), `Em vez de ${brl(p.original)}: economia de ${brl(p.original - p.totalPago)}`),
    kpi('Lazer durante o plano', `≈ ${brl(p.lazerMedio)}`, `Média por mês · mínimo de ${brl(cfg.lazerMin)}`),
  ].join('') + comparacao;

  $('planoMarcos').innerHTML = p.meses.filter(m => m.pagos.length).map(m => `<div class="marco"><span>${mesCurto(m.ym)}</span>
    ${m.pagos.map(x => `<b>${esc(x.d.nome)}</b> <small>${x.tipo === 'avista' ? `paga ${brl(x.valor)} à vista` : x.tipo === 'acordo' ? `fecha o acordo · 1ª parcela ${brl(x.valor)}` : 'última parcela'}</small>`).join('<br>')}</div>`).join('');

  const g = graficoPlanoSVG(p.meses);
  $('graficoPlano').innerHTML = g.svg;
  ligarDica($('graficoPlano'), g.meta, vx => {
    const k = Math.max(0, Math.min(g.meta.n - 1, Math.floor((vx - g.meta.ml) / g.meta.passo)));
    const m = g.meta.meses[k];
    return {
      x: g.meta.X(k), pontos: { '.mira-ponto': g.meta.Y(m.falta) },
      html: `<div class="dg-data">${maiuscula(nomeMes(m.ym))}</div>
        <div class="dg-valor">${brl(m.falta)}</div><div class="dg-rotulo">ainda falta pagar</div>
        <ul>
          <li><span>Sobra do mês</span><b>${brl(m.sobra)}</b></li>
          <li class="sai"><span>Separou para as dívidas</span><b>${brl(m.guardou)}</b></li>
          ${m.parcelas ? `<li class="sai"><span>Parcelas de acordo</span><b>${brl(m.parcelas)}</b></li>` : ''}
          <li class="ent"><span>Lazer</span><b>${brl(m.lazer)}</b></li>
          <li><span>Separado acumulado</span><b>${brl(m.fundo)}</b></li>
          ${m.pagos.map(x => `<li class="extra"><span>${x.tipo === 'avista' ? 'Paga' : x.tipo === 'acordo' ? 'Acordo' : 'Última parcela'}: ${esc(x.d.nome)}</span><b>${brl(x.valor)}</b></li>`).join('')}
        </ul>`,
    };
  });

  $('tabelaPlano').innerHTML = `<thead><tr><th>Mês</th><th class="num">Sobra do mês</th><th class="num">Lazer (antes → no plano)</th><th class="num">Separa</th><th class="num">Separado</th><th>Paga</th><th class="num">Falta pagar</th></tr></thead><tbody>` +
    p.meses.map(m => `<tr class="${m.pagos.length ? 'mes-paga' : ''}"><td>${maiuscula(nomeMes(m.ym))}</td><td class="num">${brl(m.sobra)}</td>
      <td class="num"><s>${brl(m.lazerAntes)}</s> → <b>${brl(m.lazer)}</b></td>
      <td class="num valor-sai">${brl(m.guardou + m.parcelas)}</td><td class="num">${brl(m.fundo)}</td>
      <td>${m.pagos.map(x => `<span class="tag-cat aberta">${esc(x.d.nome.split(' (')[0])} · ${brl(x.valor)}</span>`).join(' ') || '—'}</td>
      <td class="num"><b>${brl(m.falta)}</b></td></tr>`).join('') + '</tbody>';
}

// "Impressão digital" do plano, para saber se mudou depois de lançado
const assinaturaPlano = p => JSON.stringify(p.meses.map(m => [m.ym, arred(m.guardou), m.pagos.map(x => x.d.id)]));

// Lança o plano nas Movimentações: um "Separar para as dívidas" por mês (o dinheiro vai para uma caixinha)
// e, nas dívidas parceladas, as parcelas do acordo. Itens já marcados como pagos ficam como estão.
function aplicarPlano() {
  estado.avulsos = estado.avulsos.filter(a => a.plano !== 'dividas' || a.pago);
  const p = simularPlano();
  const fila = p.fila;
  for (const m of p.meses) {
    const pagosAvista = m.pagos.filter(x => x.tipo === 'avista');
    if (!m.guardou && !pagosAvista.length) continue;
    const separadoAntes = arred(m.fundo + soma(pagosAvista.map(x => ({ valor: x.valor }))));
    const proxima = fila.find(d => p.pagamentos[d.id] > m.ym && p.modo(d) !== 'parcelado');
    const comentario = pagosAvista.length
      ? `Este mês: pagar ${pagosAvista.map(x => `${x.d.nome} (${brl(x.valor)})`).join(' e ')} à vista com o dinheiro separado (${brl(separadoAntes)} juntados)`
      : `Guardar numa caixinha. Juntado até aqui: ${brl(m.fundo)}${proxima ? ` · próxima: ${proxima.nome} (${brl(Number(proxima.oferta || proxima.original))}) em ${mesCurto(p.pagamentos[proxima.id])}` : ''}`;
    estado.avulsos.push({ id: uid(), descricao: 'Separar para as dívidas', tipo: 'saida', valor: arred(m.guardou), data: `${m.ym}-05`,
      categoria: 'Reserva p/ dívidas', comentario, pago: false, plano: 'dividas' });
  }
  for (const d of fila.filter(x => p.modo(x) === 'parcelado' && x.parcelamento)) {
    const n = d.parcelamento.parcelas, valor = arred(d.parcelamento.total / n);
    for (let i = 0; i < n; i++) {
      estado.avulsos.push({ id: uid(), descricao: `${d.nome} (acordo ${i + 1}/${n})`, tipo: 'saida', valor, data: `${somaMeses(p.pagamentos[d.id], i)}-10`,
        categoria: 'Dívidas', comentario: i === 0 ? 'Primeira parcela do acordo: depois de pagar, o nome sai da negativação em até 5 dias úteis' : '', pago: false, plano: 'dividas' });
    }
  }
  for (const d of dividas()) if (d.forma === 'aberta') d.planejadoPara = p.pagamentos[d.id] || null;
  cfgPlano().lancado = { em: hoje(), assinatura: assinaturaPlano(p) };
}
function tirarPlano() {
  estado.avulsos = estado.avulsos.filter(a => a.plano !== 'dividas' || a.pago);
  for (const d of dividas()) delete d.planejadoPara;
  delete cfgPlano().lancado;
}
$('btnLancarPlano').onclick = () => {
  aplicarPlano();
  avisar('Plano lançado nas Movimentações');
  salvar();
};
$('btnTirarPlano').onclick = () => {
  if (!confirm('Tirar os itens "Separar para as dívidas" das Movimentações? (os já marcados como pagos ficam)')) return;
  antesDeExcluir = JSON.stringify(estado);
  tirarPlano();
  salvar();
  depoisDeExcluir = JSON.stringify(estado);
  avisar('Plano retirado das Movimentações', { texto: '↶ Desfazer', fn: desfazerExclusao });
};

$('planoLazer').addEventListener('change', e => { cfgPlano().lazerMin = Math.max(0, parseFloat(e.target.value) || 0); salvar(); });
$('planoFila').addEventListener('click', e => {
  const b = e.target.closest('button');
  if (!b || b.disabled) return;
  const fila = filaDoPlano();
  const ids = fila.map(d => d.id);
  const cfg = cfgPlano();
  if (b.dataset.sobe !== undefined || b.dataset.desce !== undefined) {
    const i = Number(b.dataset.sobe ?? b.dataset.desce), j = b.dataset.sobe !== undefined ? i - 1 : i + 1;
    [ids[i], ids[j]] = [ids[j], ids[i]];
    cfg.ordem = ids;
    ultimoMovido = fila[i].id;
    const antes = simularPlano();
    salvar();
    const depois = simularPlano();
    const fim = x => (x.fimYm ? mesCurto(x.fimYm) : '—'), limpo = x => (x.limpo ? mesCurto(x.limpo) : '—');
    avisar(`${fila[i].nome.split(' (')[0]} agora é a ${j + 1}ª · nome limpo ${limpo(antes)} → ${limpo(depois)} · livre ${fim(antes)} → ${fim(depois)}`);
    setTimeout(() => { ultimoMovido = null; }, 50);
  } else if (b.dataset.v) {
    cfg.modo[b.closest('[data-modo]').dataset.modo] = b.dataset.v;
    salvar();
  }
});

/* ===================== Dívidas ===================== */
const dividas = () => (estado.dividas = estado.dividas || []);

// Situação de uma dívida: parcelas que faltam, quanto falta pagar e quando termina
function situacaoDivida(d) {
  if (d.forma === 'quitada') {
    return { quitada: true, parcela: 0, faltam: 0, pagas: null, total: 0, termina: null, ligada: false, valorNoMes: () => 0 };
  }
  if (d.forma === 'aberta') {
    return { aberta: true, parcela: 0, faltam: null, pagas: null, total: Number(d.oferta || d.original || 0), termina: null, ligada: false,
      original: Number(d.original || 0), valorNoMes: () => 0 };
  }
  const rec = d.recId && estado.recorrentes.find(r => r.id === d.recId);
  if (rec) {
    const fim = fimRecorrente(rec);
    const evs = gerarEventos(rec.inicio, fim || somaMeses(mesDe(hoje()), 11)).filter(e => e.ref === rec);
    const abertas = evs.filter(e => !e.pago);
    return {
      parcela: Number(rec.valor), faltam: fim ? abertas.length : null, pagas: evs.length - abertas.length,
      total: fim ? soma(abertas) : null, termina: fim, ligada: true,
      valorNoMes: ym => (evs.find(e => e.mesRef === ym) || {}).valor || 0,
    };
  }
  const parcela = Number(d.parcela);
  let faltam = d.faltam ? Number(d.faltam) : null, primeira = d.proxima;
  if (faltam) {
    // parcelas com vencimento já passado contam como pagas
    let k = 0;
    while (k < faltam && `${somaMeses(mesDe(d.proxima), k)}-${d.proxima.slice(8)}` < hoje()) k++;
    faltam -= k; primeira = `${somaMeses(mesDe(d.proxima), k)}-${d.proxima.slice(8)}`;
  }
  const termina = faltam ? somaMeses(mesDe(primeira), faltam - 1) : null;
  return {
    parcela, faltam, pagas: null, total: faltam !== null ? parcela * faltam : null, termina, ligada: false,
    valorNoMes: ym => (ym >= mesDe(d.proxima) && (!termina || ym <= termina) ? parcela : 0),
  };
}

function renderDividas() {
  const lista = dividas();
  // negativadas primeiro, depois em aberto, depois parceladas
  const peso = d => (d.forma === 'aberta' ? (d.negativada ? 0 : 1) : 2);
  const todas = lista.map(d => ({ d, s: situacaoDivida(d) })).sort((a, b) => peso(a.d) - peso(b.d));
  const sits = todas.filter(x => !x.s.quitada), quitadas = todas.filter(x => x.s.quitada);
  const abertas = sits.filter(x => x.s.aberta);
  const economiaOfertas = abertas.reduce((t, x) => t + Math.max(0, x.s.original - x.s.total), 0);
  const negativadas = abertas.filter(x => x.d.negativada).length;
  const nm = nomeMes(mesVisto);
  const doMes = sits.reduce((t, x) => t + x.s.valorNoMes(mesVisto), 0);
  const salario = soma(eventosDoMes.filter(e => e.tipo === 'entrada' && e.categoria === 'Salário'));
  const conhecidas = sits.filter(x => x.s.total !== null);
  const totalFalta = conhecidas.reduce((t, x) => t + x.s.total, 0);
  const semPrazo = sits.length - conhecidas.length;
  // com todas as dívidas em aberto no plano, o fim é o último pagamento planejado
  const planejado = abertas.length && abertas.every(x => x.d.planejadoPara);
  const livre = sits.length && !semPrazo && (!abertas.length || planejado)
    ? sits.reduce((m, x) => { const f = x.s.aberta ? x.d.planejadoPara : x.s.termina; return f > m ? f : m; }, '') : null;
  const kpi = (rot, val, extra, ruim) => `<div class="kpi ${ruim ? 'ruim' : ''} div"><div class="rotulo">${rot}</div><div class="valor">${val}</div><div class="extra">${extra}</div></div>`;
  $('kpisDiv').innerHTML = [
    kpi('Total que falta pagar', brl(totalFalta), abertas.length ? `Pagando as ofertas à vista · sem desconto seriam ${brl(totalFalta + economiaOfertas)}` : semPrazo ? `${semPrazo} sem número de parcelas: não entra na soma` : 'Soma das parcelas que ainda faltam', totalFalta > 0),
    ...(abertas.length ? [kpi('Em aberto', `${abertas.length} dívida${abertas.length > 1 ? 's' : ''}`, `${negativadas} negativada${negativadas === 1 ? '' : 's'} no CPF · as ofertas economizam ${brl(economiaOfertas)}`, negativadas > 0)] : []),
    kpi(`Parcelas em ${nm}`, brl(doMes), salario ? `${Math.round(doMes / salario * 100)}% do salário do mês` : 'Sem salário lançado neste mês'),
    ...(abertas.length ? [] : [kpi('Dívidas', String(lista.length), lista.length ? `${sits.filter(x => x.s.ligada).length} nas contas a pagar` : 'Nenhuma anotada ainda')]),
    kpi('Livre das dívidas em', livre ? maiuscula(nomeMes(livre)) : '—', livre ? (planejado ? 'Pelo plano lançado nas Movimentações' : 'Quando acaba a última parcela') : abertas.length ? 'Falta negociar as dívidas em aberto' : semPrazo ? 'Falta saber o número de parcelas' : sits.length ? '—' : quitadas.length ? 'Tudo quitado! 🎉' : 'Nada para pagar'),
  ].join('');

  if (!lista.length) {
    $('tabelaDividas').innerHTML = `<tbody><tr><td class="vazio">Nenhuma dívida anotada ainda. Use <b>+ Nova dívida</b> para começar: cartão, empréstimo, carnê, conta atrasada…</td></tr></tbody>`;
    return;
  }
  const FORMAS = { aberta: 'Em aberto', contas: 'Nas contas a pagar', salario: 'Descontada do salário', anotar: 'Só anotada' };
  $('tabelaDividas').innerHTML = `<thead><tr><th>Dívida</th><th class="num">Parcela</th><th>Faltam</th><th>Termina em</th><th class="num">Falta pagar</th><th>Juros</th><th>Como paga</th><th></th></tr></thead>
    <tbody>${[...sits, ...quitadas].map(({ d, s }) => {
      if (s.quitada) {
        return `<tr class="pago quitada-linha"><td class="desc-cel"><span class="desc-txt">${esc(d.nome)}</span>${comentDivida(d)}</td>
        <td class="num">—</td><td>—</td><td>—</td><td class="num">${d.oferta ? `<s>${brl(Number(d.oferta))}</s>` : '—'}</td><td>—</td>
        <td><span class="tag-cat ent">Quitada ✓</span></td>
        <td class="num"><button class="btn sec mini" data-editar-div="${d.id}">Editar</button></td></tr>`;
      }
      if (s.aberta) {
        const desc = s.original > s.total ? Math.round((1 - s.total / s.original) * 100) : 0;
        return `<tr class="${d.negativada ? 'atrasado' : ''}">
        <td class="desc-cel"><span class="desc-txt">${esc(d.nome)}</span>${d.negativada ? '<span class="selo-neg">Negativada</span>' : ''}${comentDivida(d)}</td>
        <td class="num">—</td>
        <td>à vista</td>
        <td>${d.planejadoPara ? `Plano: ${maiuscula(nomeMes(d.planejadoPara))}` : '—'}</td>
        <td class="num"><b>${brl(s.total)}</b>${desc ? `<div class="de-por">de <s>${brl(s.original)}</s> · <span>−${desc}%</span></div>` : ''}</td>
        <td>—</td>
        <td><span class="tag-cat aberta">${FORMAS.aberta}</span></td>
        <td class="num"><button class="btn sec mini" data-editar-div="${d.id}">Editar</button></td>
      </tr>`;
      }
      const prog = s.faltam !== null && s.pagas !== null ? s.pagas / (s.pagas + s.faltam) : null;
      const economia = d.quitar && s.total ? s.total - Number(d.quitar) : 0;
      return `<tr>
        <td class="desc-cel"><span class="desc-txt">${esc(d.nome)}</span>${comentDivida(d)}
          ${economia > 0 ? `<div class="dica-quitar">Quitando hoje por ${brl(Number(d.quitar))} você economiza <b>${brl(economia)}</b></div>` : ''}</td>
        <td class="num valor-sai">${brl(s.parcela)}</td>
        <td>${s.faltam === null ? '<span class="dica">não informado</span>' : `${s.faltam} parcela${s.faltam === 1 ? '' : 's'}`}
          ${prog !== null ? `<div class="parcela-trilho mini"><i style="width:${(prog * 100).toFixed(0)}%"></i></div><small class="dica">${s.pagas} paga${s.pagas === 1 ? '' : 's'}</small>` : ''}</td>
        <td>${s.termina ? maiuscula(nomeMes(s.termina)) : '—'}</td>
        <td class="num"><b>${s.total !== null ? brl(s.total) : '—'}</b></td>
        <td>${d.juros ? `${String(d.juros).replace('.', ',')}% ao mês` : '—'}</td>
        <td><span class="tag-cat ${d.forma === 'contas' ? '' : 'ent'}">${FORMAS[d.forma] || '—'}</span></td>
        <td class="num"><button class="btn sec mini" data-editar-div="${d.id}">Editar</button></td>
      </tr>`;
    }).join('')}</tbody>`;
}

// Comentário da dívida: escondido; aparece num balão só ao clicar no ícone
// valores escritos sem "R$" (ex.: 1.234,56) ganham o "R$" na hora de mostrar
const comRS = txt => txt.replace(/(R\$\s?)?(\d{1,3}(?:\.\d{3})*,\d{2})(?!\s?%)/g, (m, rs, n) => (rs ? m : 'R$ ' + n));
function comentDivida(d) {
  if (!d.comentario) return '';
  return `<button type="button" class="ico-coment tem" data-ver-coment title="Ver comentário" aria-label="Ver comentário">${SVG_COMENT}</button><div class="balao-coment">${comRS(esc(d.comentario))}</div>`;
}

let editandoDiv = null;
function abrirDivida(id) {
  const f = $('formDivida');
  f.reset();
  editandoDiv = id ? dividas().find(d => d.id === id) : null;
  const d = editandoDiv;
  if (d) {
    const s = situacaoDivida(d);
    const rec = d.recId && estado.recorrentes.find(r => r.id === d.recId);
    f.nome.value = d.nome; f.parcela.value = s.parcela || ''; f.faltam.value = s.faltam ?? '';
    f.proxima.value = rec ? `${rec.inicio}-${pad(Math.min(rec.dia, diasNoMes(rec.inicio)))}` : d.proxima || '';
    f.original.value = d.original || ''; f.oferta.value = d.oferta || ''; f.negativada.checked = !!d.negativada;
    f.juros.value = d.juros || ''; f.quitar.value = d.quitar || ''; f.comentario.value = d.comentario || '';
    f.querySelector(`input[name="forma"][value="${d.forma}"]`).checked = true;
  } else {
    f.proxima.value = `${mesDe(hoje()) < PRIMEIRO_MES ? PRIMEIRO_MES : mesDe(hoje())}-10`;
  }
  atualizarFormaDivida();
  $('divTitulo').textContent = d ? 'Editar dívida' : 'Nova dívida';
  $('divExcluir').hidden = !d;
  $('janelaDivida').showModal();
  f.nome.focus();
}

// Dívida em aberto pede valor e oferta; parcelada pede parcela, quantas faltam e vencimento
function atualizarFormaDivida() {
  const f = $('formDivida'), aberta = f.forma.value === 'aberta', quitada = f.forma.value === 'quitada';
  f.querySelectorAll('.so-aberta').forEach(el => { el.hidden = !aberta; });
  f.querySelectorAll('.so-parcelada').forEach(el => { el.hidden = aberta || quitada; });
  f.parcela.required = f.proxima.required = !aberta && !quitada;
  f.original.required = aberta;
}
$('formDivida').querySelectorAll('input[name="forma"]').forEach(r => r.addEventListener('change', atualizarFormaDivida));
$('btnNovaDivida').onclick = () => abrirDivida();
$('divCancelar').onclick = () => $('janelaDivida').close();
document.addEventListener('click', e => {
  if (!e.target.closest('td.aberto-var')) document.querySelectorAll('td.aberto-var').forEach(t => t.classList.remove('aberto-var'));
  if (!e.target.closest('#tabelaDividas td.aberto')) document.querySelectorAll('#tabelaDividas td.aberto').forEach(t => t.classList.remove('aberto'));
});
$('tabelaDividas').addEventListener('click', e => {
  const ic = e.target.closest('[data-ver-coment]');
  if (ic) {
    const cel = ic.closest('td');
    const abrir = !cel.classList.contains('aberto');
    document.querySelectorAll('#tabelaDividas td.aberto').forEach(t => t.classList.remove('aberto'));
    cel.classList.toggle('aberto', abrir);
    return;
  }
  const b = e.target.closest('[data-editar-div]');
  if (b) abrirDivida(b.dataset.editarDiv);
});
$('formDivida').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const d = editandoDiv || { id: uid() };
  const num = campo => (f[campo].value ? arred(parseFloat(f[campo].value)) : null);
  Object.assign(d, {
    original: num('original'), oferta: num('oferta'), negativada: f.negativada.checked,
    nome: f.nome.value.trim(), parcela: num('parcela'), faltam: f.faltam.value ? parseInt(f.faltam.value, 10) : null,
    proxima: f.proxima.value, juros: f.juros.value ? parseFloat(f.juros.value) : null, quitar: f.quitar.value ? arred(parseFloat(f.quitar.value)) : null,
    forma: f.forma.value, comentario: f.comentario.value.trim(),
  });
  let rec = d.recId && estado.recorrentes.find(r => r.id === d.recId);
  if (d.forma === 'contas') {
    // parcelas entram nas Contas a pagar como conta parcelada (categoria Dívidas)
    const dados = { descricao: d.nome, tipo: 'saida', valor: d.parcela, dia: Number(d.proxima.slice(8)), categoria: 'Dívidas',
      inicio: mesDe(d.proxima), parcelas: d.faltam };
    if (rec) {
      // ao editar, as parcelas já pagas continuam contando
      const pagas = rec ? situacaoDivida({ ...d, recId: rec.id }).pagas : 0;
      Object.assign(rec, dados, d.faltam ? { inicio: rec.inicio, parcelas: pagas + d.faltam } : { parcelas: null });
    } else {
      rec = { id: uid(), ...dados, comentario: '' };
      estado.recorrentes.push(rec);
      d.recId = rec.id;
    }
  } else if (rec) {
    removerFixa(rec.id);
    delete d.recId;
  }
  if (!editandoDiv) dividas().push(d);
  $('janelaDivida').close();
  avisar(editandoDiv ? 'Dívida atualizada' : 'Dívida anotada');
  salvar();
});
$('divExcluir').onclick = () => {
  const d = editandoDiv;
  if (!d || !confirm(`Excluir a dívida "${d.nome}"?${d.recId ? '\n\nAs parcelas dela também saem das Contas a pagar.' : ''}`)) return;
  antesDeExcluir = JSON.stringify(estado);
  if (d.recId) removerFixa(d.recId);
  estado.dividas = dividas().filter(x => x !== d);
  $('janelaDivida').close();
  salvar();
  depoisDeExcluir = JSON.stringify(estado);
  avisar('Dívida excluída', { texto: '↶ Desfazer', fn: desfazerExclusao });
};

/* ===================== Janela de lançamento ===================== */
// Entrada das férias: cai antes (data real) mas fica guardada para outro mês (campo mes)
function feriasGuardadas() {
  return estado.avulsos.find(a => a.tipo === 'entrada' && a.mes && a.mes !== mesDe(a.data) && a.categoria === 'Férias');
}
// Um gasto pode sair das férias quando é despesa avulsa feita antes do mês para o qual elas foram guardadas
function podeUsarFerias() {
  const f = $('formLanc'), fe = feriasGuardadas();
  const tipo = f.querySelector('input[name="tipo"]:checked').value;
  return !!fe && tipo === 'saida' && !$('chkFixa').checked && !!f.data.value && mesDe(f.data.value) < fe.mes;
}
function atualizarCampoFerias() {
  const pode = podeUsarFerias();
  $('campoFerias').hidden = !pode;
  if (pode) $('feriasMesAtual').textContent = nomeMes(mesDe($('formLanc').data.value)).split(' ')[0];
}

function abrirModal(item) {
  const f = $('formLanc');
  f.reset();
  editando = item || null;
  let fixa = false;
  $('campoEscopo').hidden = true;
  f.querySelector('input[name="escopo"][value="mes"]').checked = true;
  if (item && item.tipo === 'rec') {
    fixa = true;
    if (item.ev) {
      // aberto a partir de uma linha do mês: por padrão a mudança vale só para este mês
      $('campoEscopo').hidden = false;
      $('escopoMes').textContent = `(${mesCurto(item.ev.mesRef)}${item.ev.parcela ? ` · parcela ${item.ev.parcela.atual} de ${item.ev.parcela.total}` : ''})`;
    }
    preencherFixa(item);
  } else if (item && item.tipo === 'av') {
    const a = estado.avulsos.find(x => x.id === item.id);
    f.descricao.value = a.descricao; f.valor.value = a.valor; f.categoria.value = a.categoria;
    f.comentario.value = a.comentario || ''; f.data.value = a.data;
    f.querySelector(`input[name="tipo"][value="${a.tipo}"]`).checked = true;
    $('chkFerias').checked = a.tipo === 'saida' && !!a.mes && a.mes !== mesDe(a.data);
  } else {
    const h = hoje();
    f.data.value = mesDe(h) === mesVisto ? h : `${mesVisto}-10`;
    fixa = item === 'fixa';
    if (item === 'entrada') f.querySelector('input[name="tipo"][value="entrada"]').checked = true;
    editando = null;
  }
  $('chkFixa').checked = fixa;
  atualizarCampoParcelas();
  atualizarCampoFerias();
  atualizarEscopo();
  atualizarComentTodos();
  $('modalExcluir').hidden = !(item && item.evento);
  $('modal').showModal();
  (soEsteMes() ? f.valor : f.descricao).focus();
}

const soEsteMes = () => !!(editando && editando.ev && $('formLanc').escopo.value === 'mes');

// Preenche a janela com a conta fixa: os valores do mês escolhido ou os valores padrão (todos os meses)
function preencherFixa(item) {
  const f = $('formLanc'), r = estado.recorrentes.find(x => x.id === item.id);
  f.descricao.value = r.descricao; f.categoria.value = r.categoria; f.parcelas.value = r.parcelas || '';
  f.querySelector(`input[name="tipo"][value="${r.tipo}"]`).checked = true;
  if (item.ev && f.escopo.value === 'mes') {
    f.valor.value = item.ev.valor; f.data.value = item.ev.data; f.comentario.value = item.ev.comentario || '';
  } else {
    f.valor.value = r.valor;
    // sem comentário geral: mostra o do mês aberto (se tiver), que continua só naquele mês
    f.comentario.value = r.comentario || (item.ev ? item.ev.comentario : '') || '';
    $('chkComentTodos').checked = !!r.comentario;
    f.data.value = `${r.inicio}-${pad(Math.min(r.dia, diasNoMes(r.inicio)))}`;
  }
}

// "Só neste mês": dá para mudar valor, dia (dentro do mesmo mês) e comentário; o resto vale para todos os meses
function atualizarEscopo() {
  const f = $('formLanc'), so = soEsteMes();
  for (const el of [f.descricao, f.categoria, f.parcelas, $('chkFixa'), ...f.querySelectorAll('input[name="tipo"]')]) el.disabled = so;
  if (so) {
    const ym = editando.ev.mesRef;
    f.data.min = `${ym}-01`; f.data.max = ultimoDia(ym);
  } else { f.data.removeAttribute('min'); f.data.removeAttribute('max'); }
  f.data.previousSibling.textContent = so ? 'Vencimento neste mês ' : $('chkFixa').checked ? 'Primeiro vencimento ' : 'Vencimento ';
  $('modalTitulo').textContent = !editando ? 'Novo lançamento' : so ? 'Editar só este mês' : 'Editar lançamento';
}

// Conta fixa: o comentário pode valer para todos os meses ou ficar só em um mês
function mesDoComentario() {
  if (editando && editando.ev) return editando.ev.mesRef;
  if (editando && editando.tipo === 'rec') return estado.recorrentes.find(r => r.id === editando.id).inicio;
  const d = $('formLanc').data.value;
  return d ? mesDe(d) : mesVisto;
}
function atualizarComentTodos() {
  const mostrar = $('chkFixa').checked && !soEsteMes();
  $('campoComentTodos').hidden = !mostrar;
  if (mostrar) $('comentTodosDica').textContent = `(desmarcado: fica só em ${mesCurto(mesDoComentario())})`;
}

function atualizarCampoParcelas() {
  const fixa = $('chkFixa').checked;
  $('campoParcelas').hidden = !fixa;
  $('formLanc').data.previousSibling.textContent = fixa ? 'Primeiro vencimento ' : 'Vencimento ';
}

$('formLanc').querySelectorAll('input[name="escopo"]').forEach(r => r.addEventListener('change', () => {
  preencherFixa(editando); atualizarEscopo(); atualizarComentTodos();
}));
$('chkFixa').addEventListener('change', () => { atualizarCampoParcelas(); atualizarCampoFerias(); atualizarComentTodos(); });
$('formLanc').data.addEventListener('change', () => { atualizarCampoFerias(); atualizarComentTodos(); });
$('formLanc').querySelectorAll('input[name="tipo"]').forEach(r => r.addEventListener('change', atualizarCampoFerias));
$('modalCancelar').onclick = () => $('modal').close();
$('modalExcluir').onclick = () => { const ev = editando.evento; $('modal').close(); abrirExcluir([ev]); };

$('formLanc').addEventListener('submit', e => {
  e.preventDefault();
  const f = e.target;
  const tipo = f.querySelector('input[name="tipo"]:checked').value;
  const base = {
    descricao: f.descricao.value.trim(), tipo, valor: arred(parseFloat(f.valor.value)),
    categoria: f.categoria.value.trim(), comentario: f.comentario.value.trim(),
  };
  const data = f.data.value;
  const fixa = $('chkFixa').checked;
  const usarFerias = podeUsarFerias() && $('chkFerias').checked ? feriasGuardadas().mes : null;

  if (soEsteMes()) {
    const ev = editando.ev, r = ev.ref, oc = ocorrencia(ev.chave);
    if (mesDe(data) !== ev.mesRef) return avisar('Escolha um dia dentro de ' + nomeMes(ev.mesRef));
    if (base.valor !== ev.valor) {
      if (ev.pago) estado.saldo = arred(Number(estado.saldo) + (ev.tipo === 'entrada' ? 1 : -1) * (base.valor - ev.valor));
      oc.valor = base.valor; delete oc.congelado;
    }
    const dia = Number(data.slice(8));
    if (dia === Math.min(Number(r.dia), diasNoMes(ev.mesRef))) delete oc.dia; else oc.dia = dia;
    if (base.comentario !== (r.comentario || '')) oc.comentario = base.comentario; else delete oc.comentario;
    avisar(`Alterado só em ${nomeMes(ev.mesRef)}`);
    $('modal').close();
    return salvar();
  }

  // Remove o original quando muda de fixa para avulsa (ou o contrário)
  if (editando && (editando.tipo === 'rec') !== fixa) {
    if (editando.tipo === 'rec') removerFixa(editando.id);
    else estado.avulsos = estado.avulsos.filter(a => a.id !== editando.id);
    editando = null;
  }

  if (fixa) {
    const comentTodos = $('chkComentTodos').checked;
    const mesComent = editando ? mesDoComentario() : mesDe(data);
    const dados = { ...base, comentario: comentTodos ? base.comentario : '',
      dia: Number(data.slice(8)), inicio: mesDe(data), parcelas: f.parcelas.value ? parseInt(f.parcelas.value, 10) : null };
    let id = editando && editando.id;
    if (editando) Object.assign(estado.recorrentes.find(r => r.id === id), dados);
    else estado.recorrentes.push({ id: (id = uid()), ...dados });
    if (!comentTodos) {
      // comentário só de um mês
      const oc = ocorrencia(`${id}|${mesComent}`);
      if (base.comentario) oc.comentario = base.comentario; else delete oc.comentario;
    }
  } else if (editando) {
    const a = estado.avulsos.find(x => x.id === editando.id);
    if (a.pago) {
      const efeito = (t, v) => (t === 'entrada' ? v : -v);
      estado.saldo = arred(estado.saldo - efeito(a.tipo, a.valor) + efeito(base.tipo, base.valor));
    }
    Object.assign(a, base, { data });
    if (usarFerias) a.mes = usarFerias; else if (a.tipo === 'saida') delete a.mes;
  } else {
    estado.avulsos.push({ id: uid(), pago: false, ...base, data, ...(usarFerias ? { mes: usarFerias } : {}) });
  }
  avisar(editando ? 'Lançamento atualizado' : 'Lançamento adicionado');
  $('modal').close();
  mesVisto = usarFerias || (mesDe(data) < mesVisto && fixa ? mesVisto : mesDe(data));
  salvar();
});

function removerFixa(id) {
  estado.recorrentes = estado.recorrentes.filter(r => r.id !== id);
  for (const k of Object.keys(estado.ocorrencias)) if (k.startsWith(id + '|')) delete estado.ocorrencias[k];
}

/* ===================== Eventos ===================== */
// menu hambúrguer (celular)
function menuAberto(abrir) {
  document.querySelector('.lateral').classList.toggle('menu-aberto', abrir);
  $('btnMenu').setAttribute('aria-expanded', abrir);
  $('btnMenu').setAttribute('aria-label', abrir ? 'Fechar menu' : 'Abrir menu');
}
$('btnMenu').addEventListener('click', () => menuAberto(!document.querySelector('.lateral').classList.contains('menu-aberto')));
document.addEventListener('click', e => { if (!e.target.closest('.lateral')) menuAberto(false); });
document.querySelectorAll('.menu a').forEach(a => a.addEventListener('click', ev => {
  menuAberto(false);
  ev.preventDefault();
  viewAtual = a.dataset.view;
  document.querySelectorAll('.menu a').forEach(x => x.classList.toggle('ativo', x === a));
  document.querySelectorAll('.view').forEach(v => { v.hidden = v.id !== `view-${viewAtual}`; });
  $('tituloView').textContent = TITULOS[viewAtual];
  window.scrollTo(0, 0);
}));

$('saldoAtual').addEventListener('change', e => {
  const v = parseFloat(e.target.value);
  if (isNaN(v)) return render();
  estado.saldo = arred(v);
  estado.saldoAtualizadoEm = hoje();
  avisar('Saldo atualizado');
  salvar();
});

$('anoAnt').onclick = () => { mesVisto = somaMeses(mesVisto, -12); render(); };
$('anoProx').onclick = () => { mesVisto = somaMeses(mesVisto, 12); render(); };
$('meses').addEventListener('click', e => {
  const m = e.target.dataset.mes;
  if (m) { mesVisto = m; selecionados.clear(); render(); }
});
for (const g of ['ent', 'sai']) {
  const cfg = GRUPOS[g];
  $(cfg.abas).addEventListener('click', e => {
    const b = e.target.closest('button');
    if (!b) return;
    if (g === 'ent') filtroEnt = b.dataset.filtro; else filtro = b.dataset.filtro;
    renderTabela();
  });
  $(cfg.corpo).addEventListener('click', e => {
    const d = e.target.dataset;
    if (d.pago !== undefined) {
      const ev = eventosDoMes[Number(d.pago)];
      marcarPago(ev, !ev.pago);
    } else if (e.target.closest('[data-editar]')) {
      const ev = eventosDoMes[Number(e.target.closest('[data-editar]').dataset.editar)];
      abrirModal({ tipo: ev.origem, id: ev.ref.id, ev: ev.origem === 'rec' ? ev : null, evento: ev });
    } else if (e.target.closest('[data-excluir]')) {
      abrirExcluir([eventosDoMes[Number(e.target.closest('[data-excluir]').dataset.excluir)]]);
    }
  });
  $(cfg.corpo).addEventListener('change', e => {
    const d = e.target.dataset;
    if (d.sel !== undefined) {
      const ev = eventosDoMes[Number(d.sel)];
      e.target.checked ? selecionados.add(ev.chave) : selecionados.delete(ev.chave);
      renderTabela();
    } else if (d.valor !== undefined) {
      mudarValor(eventosDoMes[Number(d.valor)], arred(parseFloat(e.target.value)));
    } else if (d.coment !== undefined) {
      mudarComentario(eventosDoMes[Number(d.coment)], e.target.value.trim());
    }
  });
  // comentário escondido: aparece só clicando no ícone de balão
  // ícone ✎ (variável): mostra/esconde o balão com o que mudou neste mês
  $(cfg.corpo).addEventListener('click', e => {
    const ic = e.target.closest('[data-ver-var]');
    if (!ic) return;
    const cel = ic.closest('td');
    const abrir = !cel.classList.contains('aberto-var');
    document.querySelectorAll('td.aberto-var').forEach(t => t.classList.remove('aberto-var'));
    cel.classList.toggle('aberto-var', abrir);
  });
  // o balão abre só pelo ícone; o mousedown não tira o foco, para o 2º clique fechar
  $(cfg.corpo).addEventListener('mousedown', e => {
    if (e.target.closest('[data-abrir-coment]')) e.preventDefault();
  });
  $(cfg.corpo).addEventListener('click', e => {
    const ic = e.target.closest('[data-abrir-coment]');
    if (!ic) return;
    const t = ic.closest('tr')?.querySelector('textarea.coment-linha');
    if (!t) return;
    if (document.activeElement === t) { t.blur(); return; }
    t.closest('tr').classList.add('aberto'); // precisa estar visível para receber o foco
    ajustarAltura(t);
    t.focus();
    t.setSelectionRange(t.value.length, t.value.length);
  });
  $(cfg.corpo).addEventListener('focusout', e => {
    if (e.target.matches('textarea.coment-linha')) e.target.closest('tr')?.classList.remove('aberto');
  });
  // comentário: cresce conforme digita, Enter salva
  $(cfg.corpo).addEventListener('input', e => {
    if (e.target.matches('textarea.coment-linha')) ajustarAltura(e.target);
  });
  $(cfg.corpo).addEventListener('focusin', e => {
    if (e.target.matches('textarea.coment-linha')) ajustarAltura(e.target);
  });
  $(cfg.corpo).addEventListener('keydown', e => {
    if (e.target.matches('textarea.coment-linha') && e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.target.blur(); }
    if (e.target.matches('textarea.coment-linha') && e.key === 'Escape') { e.target.value = e.target.defaultValue; e.target.blur(); }
  });
  $(cfg.chk).addEventListener('change', e => {
    for (const ev of eventosDoMes.filter(cfg.filtros[filtroDe(g)])) {
      e.target.checked ? selecionados.add(ev.chave) : selecionados.delete(ev.chave);
    }
    renderTabela();
  });
}


$('btnNovo').onclick = () => abrirModal();
$('btnAdd').onclick = () => abrirModal();
$('btnAddEnt').onclick = () => abrirModal('entrada');

function pagarSelecionados(tipo) {
  const alvos = eventosDoMes.filter(e => e.tipo === tipo && selecionados.has(e.chave) && !e.pago);
  const palavra = tipo === 'entrada' ? 'recebido(s)' : 'pago(s)';
  if (!alvos.length) return avisar(`Os selecionados já estão marcados como ${palavra}`);
  for (const ev of alvos) {
    if (ev.origem === 'rec') definirPagoFixa(ev, true); else ev.ref.pago = true;
    estado.saldo = arred(estado.saldo + (tipo === 'entrada' ? 1 : -1) * ev.valor);
    selecionados.delete(ev.chave);
  }
  estado.saldoAtualizadoEm = hoje();
  avisar(`${alvos.length} marcado(s) como ${palavra}. Saldo agora: ${brl(estado.saldo)}`);
  salvar();
}

function removerSelecionados(tipo) {
  const alvos = eventosDoMes.filter(e => e.tipo === tipo && selecionados.has(e.chave));
  if (alvos.length) abrirExcluir(alvos);
}

/* ===================== Excluir (contas e entradas) ===================== */
let paraExcluir = [];
let antesDeExcluir = null; // cópia dos dados antes da última exclusão, para poder desfazer
let depoisDeExcluir = null;
function desfazerExclusao() {
  if (!antesDeExcluir) return;
  // só desfaz se nada mudou depois da exclusão (senão perderia essas mudanças)
  if (JSON.stringify(estado) !== depoisDeExcluir) { antesDeExcluir = null; return avisar('Não dá para desfazer: houve outras mudanças depois da exclusão'); }
  estado = JSON.parse(antesDeExcluir);
  antesDeExcluir = null;
  selecionados.clear();
  salvar();
  avisar('Exclusão desfeita');
}
// Ctrl+Z desfaz a última exclusão (fora de campos de texto)
document.addEventListener('keydown', e => {
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && antesDeExcluir && !(e.target.matches && e.target.matches('input, textarea'))) {
    e.preventDefault(); desfazerExclusao();
  }
});
function abrirExcluir(eventos) {
  paraExcluir = eventos;
  const f = $('formExcluir');
  f.reset();
  const ent = eventos.every(e => e.tipo === 'entrada');
  const fixas = eventos.filter(e => e.origem === 'rec');
  const nome = e => esc(e.parcela ? `${e.nome} (parcela ${e.parcela.atual} de ${e.parcela.total})` : e.descricao);
  $('exclTitulo').textContent = eventos.length > 1 ? `Excluir ${eventos.length} ${ent ? 'entradas' : 'lançamentos'}` : `Excluir ${ent ? 'entrada' : 'conta'}`;
  $('exclTexto').innerHTML = eventos.length > 1
    ? eventos.map(e => `<span>• ${nome(e)} · ${brl(e.valor)}</span>`).join('')
    : `<span><b>${nome(eventos[0])}</b> · ${brl(eventos[0].valor)} · ${nomeMes(eventos[0].mesRef)}</span>`;
  $('exclOpcoes').hidden = !fixas.length;
  $('exclFixasTxt').textContent = fixas.length > 1 || eventos.length > 1
    ? `${fixas.map(e => e.nome || e.descricao).join(', ')} ${fixas.length > 1 ? 'se repetem' : 'se repete'} todo mês. Excluir:`
    : `${eventos[0].parcela ? 'É uma compra parcelada' : 'Essa conta se repete todo mês'}. Excluir:`;
  $('exclMesTxt').textContent = `(${mesCurto(eventos[0].mesRef)})`;
  const pagos = eventos.filter(e => e.pago);
  $('exclSaldo').hidden = !pagos.length;
  if (pagos.length) {
    const efeito = pagos.reduce((s, e) => s + (e.tipo === 'entrada' ? e.valor : -e.valor), 0);
    $('exclSaldoTxt').innerHTML = `Já ${pagos.length > 1 ? 'estão marcados' : 'está marcado'} como ${ent ? 'recebido' : 'pago'}. ` +
      `<b>Desfazer no saldo</b> (${efeito > 0 ? '−' : '+'}${brl(Math.abs(efeito))}). Desmarque se o dinheiro realmente ${ent ? 'entrou' : 'saiu'}.`;
  }
  $('janelaExcluir').showModal();
}

$('exclCancelar').onclick = () => $('janelaExcluir').close();
$('formExcluir').addEventListener('submit', e => {
  e.preventDefault();
  const alcance = e.target.alcance.value;
  const desfazer = $('chkExclSaldo').checked;
  antesDeExcluir = JSON.stringify(estado);
  for (const ev of paraExcluir) {
    if (ev.pago && desfazer) estado.saldo = arred(Number(estado.saldo) - (ev.tipo === 'entrada' ? ev.valor : -ev.valor));
    if (ev.origem === 'av') {
      estado.avulsos = estado.avulsos.filter(a => a.id !== ev.ref.id);
    } else if (alcance === 'todos' || (alcance === 'diante' && ev.mesRef <= ev.ref.inicio)) {
      removerFixa(ev.ref.id);
    } else if (alcance === 'diante') {
      // encerra a conta no mês anterior e limpa as mudanças dos meses seguintes
      ev.ref.ate = somaMeses(ev.mesRef, -1);
      for (const k of Object.keys(estado.ocorrencias)) {
        const [id, ym] = k.split('|');
        if (id === ev.ref.id && ym > ev.ref.ate) delete estado.ocorrencias[k];
      }
    } else {
      estado.ocorrencias[ev.chave] = { removido: true };
    }
    selecionados.delete(ev.chave);
  }
  $('janelaExcluir').close();
  const n = paraExcluir.length;
  paraExcluir = [];
  salvar();
  depoisDeExcluir = JSON.stringify(estado);
  avisar(n > 1 ? `${n} itens excluídos` : 'Excluído', { texto: '↶ Desfazer', fn: desfazerExclusao });
});

$('btnPagar').onclick = () => pagarSelecionados('saida');
$('btnRemover').onclick = () => removerSelecionados('saida');
$('btnReceber').onclick = () => pagarSelecionados('entrada');
$('btnRemoverEnt').onclick = () => removerSelecionados('entrada');

['simValor', 'simData'].forEach(id => $(id).addEventListener('input', renderSimulador));
$('simAdicionar').onclick = () => {
  const valor = parseFloat($('simValor').value), data = $('simData').value;
  if (!valor || !data) return;
  estado.avulsos.push({ id: uid(), descricao: $('simDesc').value.trim() || 'Gasto extra', tipo: 'saida', valor: arred(valor),
    data, categoria: 'Outros', comentario: 'Adicionado pelo simulador', pago: false });
  $('simValor').value = ''; $('simDesc').value = '';
  mesVisto = mesDe(data);
  avisar('Despesa adicionada');
  salvar();
};

$('exportar').onclick = () => {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(estado, null, 2)], { type: 'application/json' }));
  a.download = `backup-financeiro-${hoje()}.json`;
  a.click();
  URL.revokeObjectURL(a.href);
};
$('importar').addEventListener('change', async e => {
  const arq = e.target.files[0];
  if (!arq) return;
  try {
    const dados = JSON.parse(await arq.text());
    if (!Array.isArray(dados.recorrentes) || !Array.isArray(dados.avulsos)) throw new Error();
    dados.ocorrencias = dados.ocorrencias || {};
    estado = migrar(dados);
    avisar('Backup importado');
    salvar();
  } catch {
    alert('Esse arquivo não parece um backup deste sistema.');
  }
  e.target.value = '';
});
$('resetar').onclick = () => {
  if (!confirm('Apagar todos os dados e voltar ao início? Faça um backup antes, se quiser guardar.')) return;
  estado = dadosIniciais();
  avisar('Dados reiniciados');
  salvar();
};

/* ===================== Início ===================== */
$('simData').value = hoje();
// plano pedido pelo usuário: lança uma vez ao abrir
if (estado.planoDividas && estado.planoDividas.aplicarPendente) {
  delete estado.planoDividas.aplicarPendente;
  aplicarPlano();
  localStorage.setItem(CHAVE, JSON.stringify(estado));
}
localStorage.removeItem('controle-financeiro-layout');
render();
$('btnEntrar').onclick = () => entrarComGoogle();
$('btnSair').onclick = () => sairDaConta();
// cópia do que havia neste aparelho antes de sincronizar: dá para recuperar a qualquer momento
function renderRecuperar() {
  const bruto = localStorage.getItem(SYNC_ANTES);
  let d = null;
  try { d = bruto && JSON.parse(bruto); } catch (e) { d = null; }
  $('blocoRecuperar').hidden = !d || dadosVazios(d);
  if (!d || dadosVazios(d)) return;
  const n = (d.recorrentes || []).length + (d.avulsos || []).length;
  $('recuperarResumo').textContent = `${n} lançamentos, ${(d.dividas || []).length} dívidas, saldo ${brl(Number(d.saldo || 0))}.`;
}
$('btnRecuperar').onclick = () => {
  if (!confirm('Trocar os dados atuais pelos que estavam neste aparelho? Eles vão para a nuvem e aparecem também no celular.')) return;
  usarDadosDesteAparelho();
  localStorage.removeItem(SYNC_ANTES);
  renderRecuperar();
};
iniciarSync();
// app instalável no celular (funciona em https ou localhost)
if ('serviceWorker' in navigator && window.isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => {});
