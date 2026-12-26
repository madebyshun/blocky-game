// What each USDC shop item costs (Game Mode's Supply Shop pays USDC to the BaseCityFlywheel vault). The server
// checks a saved receipt against this table, so a client can't claim a cheaper price. test/security.mjs keeps it
// identical to SHOP_CATALOG in src/game-world.js.
export const USDC_PRICES = { 'pickaxe-3': 2, 'battery-2': 1, 'chip-rig': 2, 'stock-tower': 3, 'x402-booth': 2, billboard: 1, 'neon-lamp': 0.5, 'gold-statue': 5, 'warp-beacon': 0.5 };
// Fight colours (FX_SKINS in src/game-world.js). The first list is earned with silicon and cores; the second is
// paid for in $BASECITY, `usd` worth sent to the vault, and the server keeps one only with a payment it has checked.
export const FREE_SKINS = ['ice', 'gold', 'toxic', 'ember', 'rift', 'base', 'cup']; // 'cup' is won in the Rift Cup, not bought
export const TOKEN_SKINS = { prism: 2, solar: 2, mintgreen: 5 };
