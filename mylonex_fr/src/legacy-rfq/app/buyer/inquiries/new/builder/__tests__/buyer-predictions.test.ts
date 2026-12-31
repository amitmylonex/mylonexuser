import { describe, expect, it } from "vitest";
import { parsePlainDescription as parse } from "../parse-text";

describe("percentages written without a percent sign", () => {
  it.each([
    ["100 cotton", "100% Cotton"], ["cotton 100", "100% Cotton"], ["pure cotton twill 120 gsm", "100% Cotton"],
    ["100 cotton twill 120 gsm 3000 m", "100% Cotton"], ["100 organic cotton", "100% Cotton"], ["100 cotton fabric for shirts", "100% Cotton"],
    ["60 cotton 40 polyester", "60% Cotton 40% Polyester"], ["60 cotton and 40 polyester", "60% Cotton 40% Polyester"],
  ])("reads %s", (source, blend) => {
    const line = parse(source);
    expect(line.blend).toBe(blend);
    expect(line.warnings.join(" ")).toContain("Please check it.");
  });
  it.each(["100 m cotton", "40s cotton", "40 cotton", "500 cotton", "100 cotton shirts", "cotton 100 gsm", "cotton 100, 58 inches",
    "60 cotton 30 polyester", "100 cotton 100 polyester"])("does not guess for %s", (source) => {
    expect(parse(source).blend).not.toContain("%");
  });
});

describe("fabric state from a finish", () => {
  it.each(["cotton twill soft finish", "cotton twill peach finish 58 inches", "cotton twill mercerised"])("selects dyed for %s", (source) => {
    expect(parse(source)).toMatchObject({ draft: { fabricState: "dyed" }, fabricStateInferred: true });
  });
  it("keeps the state the buyer mentioned", () => {
    expect(parse("cotton poplin soft finish printed").draft.fabricState).toBe("printed");
    expect(parse("cotton poplin soft finish RFD").draft.fabricState).toBe("rfd");
    expect(parse("cotton twill soft finish greige").draft.fabricState).toBe("greige");
  });
  it.each(["cotton twill", "cotton desized scoured", "cotton twill not dyed soft finish", "cotton poplin digital print soft finish"])(
    "leaves the state empty for %s", (source) => { expect(parse(source).draft.fabricState).toBeUndefined(); });
});
