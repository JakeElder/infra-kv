import { describe, expect, test } from "bun:test";
import { Type } from "@sinclair/typebox";
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createReactRuntimeConfig } from "../../src/runtime-config/react";

const keys = {
  "maintenance-mode": { schema: Type.Boolean(), defaultValue: false },
  theme: {
    schema: Type.Object({ name: Type.String() }),
    defaultValue: { name: "dark" },
  },
};

describe("React runtime config", () => {
  test("provides typed initial values to hooks", () => {
    const { RuntimeConfigProvider, useRuntimeConfig } =
      createReactRuntimeConfig(keys);
    const View = () => {
      const enabled = useRuntimeConfig("maintenance-mode");
      const theme = useRuntimeConfig("theme");
      return createElement("span", null, `${theme.name}:${String(enabled)}`);
    };
    const html = renderToString(
      createElement(
        RuntimeConfigProvider,
        {
          initialValues: {
            "maintenance-mode": true,
            theme: { name: "light" },
          },
        },
        createElement(View),
      ),
    );
    expect(html).toContain("light:true");
  });

  test("provides the complete typed snapshot", () => {
    const { RuntimeConfigProvider, useRuntimeConfig } =
      createReactRuntimeConfig(keys);
    const View = () => {
      const { "maintenance-mode": enabled, theme } = useRuntimeConfig();
      return createElement("span", null, `${theme.name}:${String(enabled)}`);
    };
    const html = renderToString(
      createElement(
        RuntimeConfigProvider,
        {
          initialValues: {
            "maintenance-mode": true,
            theme: { name: "light" },
          },
        },
        createElement(View),
      ),
    );
    expect(html).toContain("light:true");
  });

  test("rejects hook use without a provider", () => {
    const { useRuntimeConfig } = createReactRuntimeConfig(keys);
    const View = () => String(useRuntimeConfig("maintenance-mode"));
    expect(() => renderToString(createElement(View))).toThrow(
      "useRuntimeConfig requires RuntimeConfigProvider",
    );
  });
});
