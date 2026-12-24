import { createRef } from "react";
import { screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Wrench } from "lucide-react";
import { describe, expect, it, vi } from "vitest";

import { renderWithProviders as render } from "@/test/test-utils";
import { ComponentTestHeader } from "./ComponentTestHeader";

describe("ComponentTestHeader", () => {
  it("labels the component, exposes the heading ref, and clears", async () => {
    const onClear = vi.fn();
    const headingRef = createRef<HTMLHeadingElement>();
    render(
      <ComponentTestHeader
        title="Test tool"
        icon={Wrench}
        label="Search issues"
        onClear={onClear}
        clearAccessibleLabel="Clear selected tool"
        headingRef={headingRef}
      />,
    );

    headingRef.current?.focus();
    expect(screen.getByRole("heading", { name: "Test tool" })).toHaveFocus();
    expect(screen.getByText("Search issues")).toHaveAttribute("title", "Search issues");

    const clearButton = screen.getByRole("button", { name: "Clear selected tool" });
    expect(clearButton).toHaveTextContent("Clear");
    await userEvent.click(clearButton);
    expect(onClear).toHaveBeenCalledOnce();
  });
});
