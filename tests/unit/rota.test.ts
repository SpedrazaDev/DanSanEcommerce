import { expect, it } from "vitest"

// Temporal: comprueba que una prueba rota impide publicar. Se revierte enseguida.
it("falla a propósito", () => expect(1).toBe(2))
