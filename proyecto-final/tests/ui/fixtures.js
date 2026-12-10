const base = require("@playwright/test");
const { startStack } = require("../support/stack");

/**
 * Fixture "app": levanta Inventory + Booking + Gateway en puertos libres para
 * cada prueba y los detiene al terminar. Así cada escenario parte de los datos
 * iniciales (R101 y R102 disponibles, R103 no disponible).
 * Con test.use({ appOptions: { inventory: false } }) se simula Inventory caído.
 */
exports.test = base.test.extend({
  appOptions: [{ inventory: true }, { option: true }],
  app: async ({ appOptions }, use) => {
    const stack = await startStack(appOptions);
    await use(stack);
    await stack.stop();
  },
});
exports.expect = base.expect;
