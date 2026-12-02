/** @jest-environment node */
import {
  addressWithBusinessEmail,
  businessEmailFromAddress,
  configuredBusinessEmail,
} from "./business-contact";

describe("Business document email", () => {
  it("defaults missing settings and appends the email once", () => {
    expect(configuredBusinessEmail({})).toBe("support@haircreed.com");
    const address = addressWithBusinessEmail("Lekki, Lagos");
    expect(address).toBe("Lekki, Lagos\nsupport@haircreed.com");
    expect(addressWithBusinessEmail(address)).toBe(address);
  });

  it("keeps the email captured on an existing document", () => {
    const address = "Lekki, Lagos\nhello@haircreed.com";
    expect(addressWithBusinessEmail(address, "new@haircreed.com")).toBe(
      address,
    );
    expect(businessEmailFromAddress(address)).toBe("hello@haircreed.com");
  });

  it("places an email after the rest of an address without discarding details", () => {
    expect(
      addressWithBusinessEmail(
        "Shop 5\nEmail: hello@haircreed.com\nLekki",
        "new@haircreed.com",
      ),
    ).toBe("Shop 5\nEmail: hello@haircreed.com\nLekki\nhello@haircreed.com");
  });
});
