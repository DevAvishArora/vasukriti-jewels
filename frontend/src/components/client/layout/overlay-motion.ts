/**
 * Opening motion of the storefront's overlays (bag drawer, phone menu, search dialog): 250 ms in,
 * 200 ms out, transform and opacity only, and none for visitors who ask for reduced motion.
 */
// animate-none! outranks the data-[state] animation classes, which are more specific
export const PANEL_MOTION =
  'data-[state=open]:duration-[250ms] data-[state=closed]:duration-200 data-[state=open]:ease-out motion-reduce:animate-none!';
export const BACKDROP_MOTION = 'data-[state=open]:duration-[250ms] data-[state=closed]:duration-200 motion-reduce:animate-none!';
