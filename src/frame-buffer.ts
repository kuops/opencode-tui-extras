import type { OptimizedBuffer } from "@opentui/core";

/** A frame's size and cell arrays, as plain properties. */
export type FrameBuffer = Pick<OptimizedBuffer, "buffers" | "width" | "height">;

/**
 * Reads a frame's size and cell arrays once, so per-cell loops can use them
 * freely.
 *
 * In the TUI the buffer is backed by the native renderer: `width`, `height`
 * and `buffers` are getters that make a cross-language call on every read.
 * Reading them per cell costs tens of milliseconds per frame, so every pass
 * starts by taking this snapshot.
 */
export function frameBuffer(buffer: FrameBuffer): FrameBuffer {
  return { buffers: buffer.buffers, width: buffer.width, height: buffer.height };
}
