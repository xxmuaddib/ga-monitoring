// Seeds the `properties` collection.
//
// A monitored site is a row, not code. Adding Moruq or Denova later means
// inserting a document here (or straight into Mongo) and granting the service
// account Viewer on the property — no collector change, no API change, no
// dashboard change. That is why nothing downstream of this file ever mentions
// sky.am or sky-dental.am by name.

import { collections } from "./db.js"

const SEED_PROPERTIES = [
  {
    key: "skyam",
    label: "sky.am",
    ga4PropertyId: "464482359",
    siteUrl: "https://sky.am",
    // Since the SKY-796 cookie banner, GTM only loads after the visitor
    // accepts, so these sessions undercount real traffic by design. The flag
    // puts a label on the card so nobody reads the gap as a traffic drop.
    consentGated: true,
    enabled: true,
    notes: "Consent-gated since SKY-796: sessions undercount real traffic by design.",
  },
  {
    key: "skydental",
    label: "sky-dental.am",
    ga4PropertyId: "566269905",
    siteUrl: "https://sky-dental.am",
    consentGated: false,
    enabled: true,
    notes: "Tagged under SKY-1182.",
  },
]

export async function seedProperties() {
  const { properties } = collections()
  for (const property of SEED_PROPERTIES) {
    // $setOnInsert only: a seed re-run on an existing install must not undo
    // an edit someone made to a row by hand (a disabled property, a corrected
    // property id). The seed establishes rows; it does not own them.
    await properties.updateOne(
      { key: property.key },
      { $setOnInsert: property },
      { upsert: true },
    )
  }
  return properties.find({}).sort({ key: 1 }).toArray()
}

export async function listEnabledProperties() {
  const { properties } = collections()
  return properties.find({ enabled: true }).sort({ key: 1 }).toArray()
}

export { SEED_PROPERTIES }
