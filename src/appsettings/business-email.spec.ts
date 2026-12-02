/** @jest-environment node */
import db from "../database/database";
import { AppSettingsReadService } from "./appsettings-read.service";
import { AppSettingsService } from "./appsettings.service";

describe("Business email settings", () => {
  afterEach(() => jest.restoreAllMocks());

  it("defaults older settings without altering other fields", async () => {
    const repository = {
      rows: jest
        .fn()
        .mockResolvedValue([
          {
            id: "s1",
            settings: JSON.stringify({ vatRate: 0, businessName: "HairCreed" }),
          },
        ]),
      parseJson: (value: string) => JSON.parse(value),
    };
    const result = await new AppSettingsReadService(
      repository as any,
    ).currentSettings({});
    expect(result.data.settings).toEqual({
      vatRate: 0,
      businessName: "HairCreed",
      businessEmail: "support@haircreed.com",
    });
  });

  it("preserves a configured email when an older client updates settings", async () => {
    const existing = {
      id: "s1",
      settings: { vatRate: 0, businessEmail: "hello@haircreed.com" },
    };
    jest.spyOn(db, "query").mockResolvedValue({ AppSettings: [existing] });
    const transact = jest.spyOn(db, "transact").mockResolvedValue(undefined);
    await new AppSettingsService().update("s1", { settings: { vatRate: 2 } });
    expect(transact.mock.calls[0][0]).toEqual(
      expect.objectContaining({
        value: {
          settings: { vatRate: 2, businessEmail: "hello@haircreed.com" },
        },
      }),
    );
  });

  it("rejects invalid configured emails", async () => {
    jest
      .spyOn(db, "query")
      .mockResolvedValue({
        AppSettings: [{ id: "s1", settings: { vatRate: 0 } }],
      });
    const transact = jest.spyOn(db, "transact").mockResolvedValue(undefined);
    await expect(
      new AppSettingsService().update("s1", {
        settings: { vatRate: 0, businessEmail: "bad email" },
      }),
    ).rejects.toThrow("valid business email");
    expect(transact).not.toHaveBeenCalled();
  });
});
