import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { beforeEach, describe, expect, it, vi } from "vitest";
const mocks = vi.hoisted(() => ({ lookup: vi.fn(), request: vi.fn() }));
vi.mock("node:dns/promises", () => ({ lookup: mocks.lookup }));
vi.mock("node:https", () => ({ request: mocks.request }));
import { downloadRemoteImage } from "./remote-images";
function transport(status = 200, bytes = Buffer.alloc(32), type = "image/png") {
  let options: Record<string, unknown> = {};
  mocks.request.mockImplementation((_url, opts, onResponse) => {
    options = opts;
    const req = Object.assign(new EventEmitter(), {
      end: vi.fn(),
      destroy: vi.fn(),
    });
    req.destroy.mockImplementation((error) => {
      queueMicrotask(() => {
        if (error) req.emit("error", error);
        req.emit("close");
      });
      return req;
    });
    req.end.mockImplementation(() =>
      queueMicrotask(() => {
        const res = Object.assign(new PassThrough(), {
          statusCode: status,
          headers: { "content-type": type },
        });
        onResponse(res);
        if (!res.destroyed) res.end(bytes);
        res.on("close", () => req.emit("close"));
      }),
    );
    return req;
  });
  return () => options;
}
describe("approved remote image transport", () => {
  beforeEach(() => {
    vi.resetAllMocks();
    mocks.lookup.mockResolvedValue([{ address: "8.8.8.8", family: 4 }]);
  });
  it("pins the validated public DNS address and sends no browser/session credentials", async () => {
    const png = Buffer.alloc(32);
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]).copy(png);
    png.write("IHDR", 12);
    png.writeUInt32BE(640, 16);
    png.writeUInt32BE(240, 20);
    const options = transport(200, png);
    expect(
      (
        await downloadRemoteImage("https://images.school.test/table.png", [
          "images.school.test",
        ])
      )?.mediaType,
    ).toBe("image/png");
    const callback = vi.fn();
    (
      options().lookup as (
        host: string,
        options: object,
        callback: (...args: unknown[]) => void,
      ) => void
    )("images.school.test", {}, callback);
    expect(callback).toHaveBeenCalledWith(null, "8.8.8.8", 4);
    expect(options().headers).toEqual({ Accept: "image/png,image/jpeg" });
  });
  it("refuses private DNS answers before connecting", async () => {
    mocks.lookup.mockResolvedValue([{ address: "127.0.0.1", family: 4 }]);
    await expect(
      downloadRemoteImage("https://images.school.test/table.png", [
        "images.school.test",
      ]),
    ).rejects.toThrow("not public");
    expect(mocks.request).not.toHaveBeenCalled();
  });
  it("does not follow redirects to another URL", async () => {
    transport(302);
    await expect(
      downloadRemoteImage("https://images.school.test/table.png", [
        "images.school.test",
      ]),
    ).rejects.toThrow("Unsupported");
    expect(mocks.request).toHaveBeenCalledTimes(1);
  });
  it("settles rejected responses even when socket destruction emits no error", async () => {
    mocks.request.mockImplementation((_url, _options, onResponse) => {
      const req = Object.assign(new EventEmitter(), {
        end: vi.fn(),
        destroy: vi.fn(),
      });
      req.destroy.mockImplementation(() => {
        queueMicrotask(() => req.emit("close"));
        return req;
      });
      req.end.mockImplementation(() =>
        queueMicrotask(() =>
          onResponse(
            Object.assign(new PassThrough(), { statusCode: 302, headers: {} }),
          ),
        ),
      );
      return req;
    });
    await expect(
      downloadRemoteImage("https://images.school.test/table.png", [
        "images.school.test",
      ]),
    ).rejects.toThrow("Unsupported image response");
  });
});
