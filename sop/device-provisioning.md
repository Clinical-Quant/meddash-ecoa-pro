# SOP - Device provisioning for eCOA data collection

| Field | Value |
|---|---|
| SOP title | Device provisioning, issue, return and retirement |
| Applies to | Meddash eCOA Pro deployments (research and education MVP) |
| Version | 1.0, 2026-12-06 |
| Register | `device_register` table (data model); worked example in `demo-data/device-register-demo.csv` |

## 1. Purpose

To make sure every device used to collect eCOA data in a study is known, configured the same way, traceable to the site and subject using it, and wiped of study data when it comes back. A response in the system should always be traceable to a registered device.

## 2. Scope

All provisioned devices (tablets and handsets supplied by the study) and BYOD enrolments recorded by a site. It covers a device from arrival in stock to retirement. It does not cover personal devices that are never enrolled in a study.

## 3. Roles

| Role | Responsibility |
|---|---|
| Site coordinator | Holds the register for the site, issues and receives devices, performs the checks in this SOP |
| Site investigator | Approves issue of a device to a subject and any replacement after loss |
| Study coordinator (sponsor side) | Supplies configured devices or the configuration standard, audits the register |
| Subject | Uses the issued device for diary entry, reports loss or damage promptly |

Names are not recorded in the register. Subjects appear by subject code only, as everywhere in this system.

## 4. The device register

One record per device, shaped on the `device_register` table in the data model, with the operating system and app version recorded alongside it.

| Field | Content |
|---|---|
| device_id | The register record id (uuid in the database) |
| site_id | The site holding the device |
| subject_id | The subject the device is issued to; empty while the device is in stock |
| device_type | tablet, phone or provisioned_handset |
| serial_number | Manufacturer serial number or study asset tag |
| os | Operating system and version as provisioned |
| app_version | Version of the eCOA app installed at provisioning and at each update |
| status | in_stock, issued, returned, retired |
| issued_at | When the device was handed to the subject |
| returned_at | When the device came back to the site |
| created_at, updated_at | Register record timestamps |

Register rules:

- A device is issued to at most one subject at a time.
- Status changes happen in the register at the moment they happen in the room, not from memory later.
- The serial number is read off the device or its asset tag, never copied from a previous record.

## 5. Provisioning procedure

For each new device, the site coordinator:

1. Records the device in the register with status in_stock: device type, serial number, operating system.
2. Updates the operating system to the version in the study configuration standard.
3. Installs the eCOA app and records the app version in the register.
4. Signs the app in with the study's site configuration (no subject signed in yet).
5. Sets the device clock to automatic network time - visit windows and audit timestamps depend on it.
6. Turns on device encryption and a screen lock, per the study configuration standard.
7. Runs the on-device check: open the demo study, complete one demo diary entry, confirm it syncs. Demo data only - a provisioned device is never tested with real subject data.
8. Charges the device, fits the study asset tag if not already present, and stores it in the site's device stock.

## 6. Issue to a subject

1. The investigator approves the issue.
2. The coordinator sets the register record: subject_id to the subject code, status issued, issued_at to now.
3. The subject is signed in on the device with their subject code and shown how to complete a diary entry, using the demo study for practice.
4. The subject is told what to do if the device is lost, damaged or stops syncing (section 8), and given the site's contact route.

## 7. Return, deprovisioning and wipe

When a subject finishes participation or hands a device back:

1. The coordinator confirms the device has synced - no responses left in the offline outbox - before anything is wiped. A device that cannot sync is escalated to the study coordinator, not wiped.
2. The register record is updated: status returned, returned_at to now, subject_id cleared.
3. The subject is signed out of the app.
4. The device is wiped back to the study's base configuration (factory reset, then section 5 steps 2 to 8 if it will be reissued).
5. A device that will not be reissued (end of study, damaged beyond use) is set to status retired after the wipe, and disposed of under the site's equipment policy.

## 8. Lost or damaged device

1. The subject reports the loss to the site as soon as they notice it.
2. The coordinator marks the register record: status stays issued until the investigator decides, and the loss is noted in the subject's study record with the date reported. If the device is recovered, it goes through section 7.
3. The investigator approves a replacement; the replacement is provisioned under section 5 and issued under section 6 as a new register record linked to the same subject code. The lost device's record is set to retired once the replacement is issued, with the loss noted.
4. Responses already synced are unaffected. Entries that existed only on the lost device are lost with it - this is recorded in the subject's study record so the compliance view's missed windows are explained.

## 9. Register upkeep

- The site coordinator reconciles the register against the physical device stock once a month: every device in the cupboard has a record, every issued record matches a subject who is still participating.
- App updates are applied to issued devices at the next site contact where possible; the app_version in the register is updated for each device as it is updated, so the register always shows which version collected which period of data.
- The study coordinator audits the register at monitoring visits against this SOP.

## 10. Related artefacts

- Data model: `device_register` table in `docs/data-model.md` and `db/schema.sql`.
- Worked example register: `demo-data/device-register-demo.csv` (invented demo rows, no real devices, no PHI).
- On-device behaviour is exercised by UAT script UAT-PAT-06 in `uat/scripts/patient-app.json` once a device build exists.
