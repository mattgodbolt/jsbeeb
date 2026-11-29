import { describe, expect, it } from "vitest";

import { errorText } from "../../src/notice.js";

describe("errorText", () => {
    it("uses an error's message", () => {
        expect(errorText(new Error("Bad disc"))).toBe("Bad disc");
    });

    it("stringifies anything else that was thrown", () => {
        expect(errorText("plain string")).toBe("plain string");
        expect(errorText(42)).toBe("42");
        expect(errorText(undefined)).toBe("undefined");
    });
});
