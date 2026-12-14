/** Demo as the View sees it: whether the app booted into demo, and the way in and out (ADR 0009). */
export interface DemoControl {
  active: boolean
  enter(): void
  leave(): void
}
