## Explore icons in chat

Ask VS Code Chat: **“Show me some Font Awesome icons for [your use case].”**
Mark this step complete after the visual gallery appears.

Ask chat to find an animation or provide its CSS, for example **“Find a bounce animation and give me its CSS.”** To preview icons with an animation in the same gallery, explicitly ask **“Show me heart icons with the bounce animation.”**

To see different combinations together, ask **“Show me five different icons with five different animations in one gallery.”**

For several styles in one gallery, ask **“Show me broken heart and heart pulse icons together”**; you can also request a specific number or all matches.

The tools first discover available icon names and animation ids with **Search icons** and **Search animations**. Each result includes a suggested get-tool call and its arguments. **Get icons** and **Get animations** then retrieve snippets for exact selections, and **Show icons** renders all selections in one app. Search results contain metadata, not snippets. Chat should reuse results already fetched for the same query, icon name and family, snippet type, or animation id while the catalog is unchanged.

Use **MCP Icon Tools** in the Icons view title menu and **MCP Animation Tools** in the Animations view title menu to enable or disable each group independently.
