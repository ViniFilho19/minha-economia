/* =====================================================================
   Versão publicada (internet): sem nenhum dado pessoal no código.
   Os seus dados vêm da sua conta na nuvem, depois de entrar com o Google.
   ===================================================================== */
function dadosIniciais() {
  return {
    versao: 18,
    saldo: 0,
    saldoAtualizadoEm: hoje(),
    recorrentes: [],
    avulsos: [],
    ocorrencias: {},
    dividas: [],
  };
}

function migrar(dados) {
  dados.recorrentes = dados.recorrentes || [];
  dados.avulsos = dados.avulsos || [];
  dados.ocorrencias = dados.ocorrencias || {};
  if (!dados.versao || dados.versao < 18) dados.versao = 18;
  return dados;
}
