import { test } from 'node:test';
import assert from 'node:assert/strict';

test('o pacote resolve o @okds/kairos', async () => {
  const mod = await import('@okds/kairos/assemble');
  assert.equal(typeof mod.assemble, 'function');
});

test('o subpath ./conhecimento resolve e exporta o contrato da capacidade de conhecimento (0.4.0)', async () => {
  const mod = await import('@okds/agent-factory/conhecimento');
  for (const nome of ['ehConhecimento', 'validarConhecimento', 'validarNomesDeConhecimento', 'itemParaTool', 'recusaDeItem', 'refsDeConhecimento']) {
    assert.equal(typeof mod[nome], 'function', nome);
  }
  assert.equal(mod.ehConhecimento({ tipo: 'conhecimento' }), true);
  assert.equal(mod.ehConhecimento({ id: 'x', tools: [] }), false);
});
