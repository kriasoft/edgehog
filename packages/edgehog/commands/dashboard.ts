// SPDX-FileCopyrightText: 2025-present Kriasoft (https://kriasoft.com)
// SPDX-License-Identifier: Apache-2.0

export async function dashboard(): Promise<void> {
  const React = await import("react");
  const { render } = await import("ink");
  const { Dashboard } = await import("../tui/Dashboard.js");

  const { waitUntilExit } = render(React.createElement(Dashboard));
  await waitUntilExit();
}
