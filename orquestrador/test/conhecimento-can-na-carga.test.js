import { test } from 'node:test';
import assert from 'node:assert/strict';
import { z } from 'zod';
import { montarConhecimento, PROTOCOLOS, ESTADO_INICIAL, ESTADO_KAIROS_VAZIO } from './helpers-conhecimento.js';
import { fecharTurnoDoDespejo } from '../src/despejo/costura.js';

/**
 * B1 (revisão da Fase 2): a carga por chave e o "sobe junto" da cauda levavam ao system o manual de função (e as
 * instruções de capacidade de ação) que o `can` do host NEGA. `pode` de `calcularCargaDoTurno` devolvia `true` para
 * capacidade de ação e `sobeJuntoDoTurno` só filtrava conhecimento; o contrato era lido sem `can`.
 * O `can` do host vale para toda ref que a fábrica monta por conta própria, de ação ou de conhecimento.
 */

const can = (requires) => !requires || !requires.includes('admin');
const tool = (name, extra = {}) => ({
  name, description: `Faz ${name}.`, schema: z.object({}), inputSchema: { type: 'object', properties: {} }, handler: async () => ({ ok: name }), ...extra,
});

// Capacidade inteira negada: a função fixa dela NÃO pode chegar pela carga por chave nem pelo "sobe junto".
const CAP_NEGADA = () => ({
  id: 'sec', descricao: 'Secreta.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-SECRETA', requires: ['admin'],
  tools: [tool('abrir', { fixa: true, description: 'MANUAL-SECRETO abrir' })],
});
// Capacidade liberada com UMA função fixa negada pelo `requires` da função.
const CAP_COM_FUNCAO_NEGADA = () => ({
  id: 'sec', descricao: 'Mista.', semanticText: 'segredo', piso: false, instrucoes: 'INSTR-PUBLICA',
  tools: [tool('livre', { fixa: true, description: 'MANUAL-LIVRE livre' }), tool('abrir', { fixa: true, requires: ['admin'], description: 'MANUAL-SECRETO abrir' })],
});
const BASE = { id: 'base', descricao: 'Piso.', tools: [tool('ler')] };

const tudoOQueOModeloLe = (t) => `${t.payload.system}\n${t.payload.mensagemDoTurno ?? ''}\n${JSON.stringify(t.payload.tools ?? '')}`;

async function tresTurnos(o) {
  let estado = ESTADO_INICIAL;
  let historico;
  const lido = [];
  const carregadas = [];
  for (let i = 0; i < 3; i += 1) {
    const t = await o.executarTurno({ texto: `conversa qualquer ${i}`, estado, historico, ctx: {} });
    lido.push(tudoOQueOModeloLe(t));
    carregadas.push(t.estado.kairos.loadedProviders);
    estado = t.estado;
    historico = t.historico;
  }
  await o.fechar();
  return { lido, carregadas };
}

const comChave = (cap) => ({
  can, catalogoDeChaves: ['k'], chaves: () => ['k'], cargaPorChave: { k: [cap] },
});

for (const protocolo of PROTOCOLOS) {
  for (const cauda of [true, false]) {
    const rotulo = `${protocolo}${cauda ? ' com cauda' : ' sem cauda'}`;

    test(`${rotulo}: capacidade de ação negada pelo can não chega ao modelo pela carga por chave (nem a função fixa dela)`, async () => {
      const { o } = montarConhecimento({
        protocolo, capacidades: [BASE, CAP_NEGADA()],
        extra: { ...comChave('sec'), despejo: { despejo: cauda, cauda } },
      });
      const { lido, carregadas } = await tresTurnos(o);
      for (const [i, texto] of lido.entries()) {
        assert.doesNotMatch(texto, /MANUAL-SECRETO|INSTR-SECRETA/, `turno ${i}`);
        assert.ok(!carregadas[i].includes('sec'), `turno ${i}: a capacidade negada não fica carregada no estado`);
      }
    });

    test(`${rotulo}: função fixa negada (requires da função) de capacidade liberada não sobe junto pela carga por chave`, async () => {
      const { o } = montarConhecimento({
        protocolo, capacidades: [BASE, CAP_COM_FUNCAO_NEGADA()],
        extra: { ...comChave('sec'), despejo: { despejo: cauda, cauda } },
      });
      const { lido } = await tresTurnos(o);
      for (const [i, texto] of lido.entries()) {
        assert.doesNotMatch(texto, /MANUAL-SECRETO/, `turno ${i}`);
      }
      assert.match(lido[0], /INSTR-PUBLICA/, 'a capacidade liberada continua carregada (controle)');
      assert.match(lido[0], /MANUAL-LIVRE/, 'a função fixa liberada continua com manual (controle)');
    });

    test(`${rotulo}: controle — o host que não nega nada recebe a capacidade e a função fixa pela chave`, async () => {
      const { o } = montarConhecimento({
        protocolo, capacidades: [BASE, CAP_NEGADA()],
        extra: { ...comChave('sec'), can: () => true, despejo: { despejo: cauda, cauda } },
      });
      const { lido } = await tresTurnos(o);
      assert.match(lido[0], /MANUAL-SECRETO/);
      assert.match(lido[0], /INSTR-SECRETA/);
    });
  }
}

// Estado de sessão que já traz a capacidade carregada (o host trocou de permissão entre os turnos): o que o `can` nega
// agora não volta pelo estado nem sobe junto.
for (const protocolo of PROTOCOLOS) {
  test(`${protocolo}: capacidade que o can nega agora não volta pelo estado de sessão (função fixa dela)`, async () => {
    const { o } = montarConhecimento({ protocolo, capacidades: [BASE, CAP_NEGADA()], extra: { can, despejo: { despejo: true, cauda: true } } });
    let estado = { ...ESTADO_INICIAL, kairos: { ...ESTADO_KAIROS_VAZIO, loadedProviders: ['base', 'sec'], hydratedTools: ['sec/tool/abrir'] } };
    let historico;
    for (let i = 0; i < 3; i += 1) {
      const t = await o.executarTurno({ texto: `conversa qualquer ${i}`, estado, historico, ctx: {} });
      assert.doesNotMatch(tudoOQueOModeloLe(t), /MANUAL-SECRETO|INSTR-SECRETA/, `turno ${i}`);
      estado = t.estado;
      historico = t.historico;
    }
    await o.fechar();
  });
}

test('fecharTurnoDoDespejo: a ref que o host nega não sobe junto para o estado do Kairos', () => {
  const capacidades = [{ id: 'sec', piso: false, tools: [{ name: 'livre', fixa: true }, { name: 'abrir', fixa: true }] }];
  const entrada = {
    kairos: { ...ESTADO_KAIROS_VAZIO, loadedProviders: ['sec'] }, estadoDoDespejo: { itens: {}, caudaSemUso: {}, descartadas: {} },
    system: { capacidades: [{ id: 'sec', funcoes: [] }] }, systemEnviado: '', cauda: [], caudaDoTurno: [],
    despejadas: { capacidades: [], funcoes: [] }, usadas: [], capacidades, caudaLigada: true, m: 1, turno: 0,
  };
  assert.deepEqual(fecharTurnoDoDespejo(entrada).sobeJunto.sort(), ['sec/tool/abrir', 'sec/tool/livre'], 'sem refNegada nada muda');
  const r = fecharTurnoDoDespejo({ ...entrada, refNegada: (ref) => ref === 'sec/tool/abrir' });
  assert.deepEqual(r.sobeJunto, ['sec/tool/livre']);
  assert.ok(!r.kairos.hydratedTools.includes('sec/tool/abrir'));
});
