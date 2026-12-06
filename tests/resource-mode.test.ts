import { describe, expect, it } from 'vitest';
import { HardwareService } from '../src/main/services/hardware';

describe('hardware effective concurrency', () => {
  const hardware = new HardwareService();

  it('caps parallelism to 1 when free RAM is critically low', () => {
    expect(hardware.getEffectiveConcurrency(6, 'performance', 1)).toBe(1);
    expect(hardware.getEffectiveConcurrency(6, 'economy', 1)).toBe(1);
  });

  it('orders modes economy <= balanced <= performance at the same RAM', () => {
    const economy = hardware.getEffectiveConcurrency(6, 'economy', 16);
    const balanced = hardware.getEffectiveConcurrency(6, 'balanced', 16);
    const performance = hardware.getEffectiveConcurrency(6, 'performance', 16);
    expect(economy).toBeLessThanOrEqual(balanced);
    expect(balanced).toBeLessThanOrEqual(performance);
    expect(performance).toBeGreaterThanOrEqual(1);
    expect(performance).toBeLessThanOrEqual(6);
  });

  it('never exceeds requested jobs or RAM-based caps', () => {
    expect(hardware.getEffectiveConcurrency(2, 'performance', 16)).toBeLessThanOrEqual(2);
    expect(hardware.getEffectiveConcurrency(8, 'balanced', 3)).toBeLessThanOrEqual(2);
  });
});
