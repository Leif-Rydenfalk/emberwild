// Classic wood name -> ours. A leaf module (no imports): parity.js reads it while modules are still initialising, and
// reading it from imported.js broke every bundled release 18:17-19:53 on 2026-12-03 (import cycle: WOODS undefined).
export const WOODS = { oak: 'oak', spruce: 'pine', birch: 'birch', jungle: 'kapok', acacia: 'acacia', dark_oak: 'duskwood', mangrove: 'mangrove', cherry: 'cherry', pale_oak: 'frostbirch', crimson: 'emberheart', warped: 'glimmerwood', bamboo: 'cane' };
