import { describe, expect, it } from "vitest";
import { describeActions, instructionsFromLogs } from "./history";

const ME = "AYsH3fYagZsPtJYGJs2jZyoPY7yP5ncTToEaFMKSCxZo";
const RAY = "DRayAUgENGQBKVaX8owNhgzkEDyoHTGVEGHVJT1E9pfH";
const CB = "ComputeBudget111111111111111111111111111111";

describe("instructionsFromLogs", () => {
  it("берёт только инструкции нашей программы верхнего уровня, не CPI Raydium", () => {
    const logs = [
      `Program ${CB} invoke [1]`,
      `Program ${CB} success`,
      `Program ${ME} invoke [1]`,
      "Program log: Instruction: Swap",
      `Program ${RAY} invoke [2]`,
      "Program log: Instruction: SwapV2",
      `Program ${RAY} success`,
      `Program ${ME} success`,
      `Program ${ME} invoke [1]`,
      "Program log: Instruction: SyncVault",
      `Program ${ME} success`,
    ];
    expect(instructionsFromLogs(logs, ME)).toEqual(["Swap", "SyncVault"]);
    expect(describeActions(["Swap", "SyncVault"]).text).toMatch(/Выход из рынка/);
  });
  it("чужая программа — пусто", () => {
    expect(instructionsFromLogs([`Program ${RAY} invoke [1]`, "Program log: Instruction: SwapV2", `Program ${RAY} success`], ME)).toEqual([]);
  });
  it("известные действия — по-русски", () => {
    expect(describeActions(["Deposit"]).text).toBe("Депозит");
    expect(describeActions(["OpenPosition"]).text).toMatch(/позиция/);
    expect(describeActions([]).text).toBe("Транзакция с vault");
  });
});
