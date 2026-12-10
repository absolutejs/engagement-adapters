import { describe, expect, test } from "bun:test";
import { Type } from "typebox";
import { manifest } from "../src/manifest";

describe("manifest schemas", () => {
  test("settings are a typebox 1.x object schema", () => {
    expect(Type.IsObject(manifest.settings)).toBe(true);
  });

  test("every implementation's settings are a typebox 1.x object schema", () => {
    for (const implementation of manifest.implements ?? []) {
      expect({
        factory: implementation.factory,
        typebox: Type.IsObject(implementation.settings),
      }).toEqual({ factory: implementation.factory, typebox: true });
    }
  });

  test("every tool input is a typebox 1.x object or union schema", () => {
    for (const tool of manifest.tools ?? []) {
      expect({
        name: tool.name,
        typebox: Type.IsObject(tool.input) || Type.IsUnion(tool.input),
      }).toEqual({ name: tool.name, typebox: true });
    }
  });
});
