# Inspector demo publishing

The Pages workflow tests the publisher on a separate runner without installing site dependencies. With no demo public key configured, the site still serves the unsigned fixtures from `static/inspector/`. Inspector can discover documented patches independently.

## Review a patch

Use the [Inspector review process](https://github.com/josh-wong/scalardb-inspector/blob/main/docs/_internal/rule-pack-format.md#demo-publication) to compare tagged sources and generate `reviewed.json`. Review the generated changes and update the approved SHA-256 in `publish.mjs` together. Use LF line endings. The publisher signs only that file's pack set and leaves release discovery to the generated docs index.

Run `node --test scripts/inspector/*.test.mjs` with Node.js 24, `zip`, and `unzip` on Linux or macOS. Run `ruby scripts/inspector/deploy.test.rb` to check deployment eligibility with a simulated main branch. The Node.js tests generate temporary Ed25519 keys and check the signed bytes, paths, expiration, pack identities, and rollover between deployments.

## Enable the demo

Only the demo publisher should hold the private key. Use a dedicated Ed25519 key, separate from test and production keys. Set the Actions secret `INSPECTOR_DEMO_SIGNING_KEY` to the PKCS#8 PEM and then set the repository variable `INSPECTOR_DEMO_PUBLIC_KEY` to the public JWK's base64url `x` value. Restrict publishing and changes to the signing workflow to trusted maintainers.

Once enabled, only the demo fork's main branch can publish. A missing or mismatched private key stops deployment. The signing job uploads only content-addressed packs, the signature, and the index. The site build replaces the fixtures in its output before Pages uploads the whole site.

Keep the `signed-inspector-packs` Actions artifacts for 16 days. Each build checks earlier signatures and pack digests from the demo fork's main branch. It retains those files through each index's 14-day lifetime and Inspector's one-day clock allowance. This lets a client finish downloading a previous index across deployments. Only the latest index lists the active packs.

For a planned key rotation, first distribute an Inspector build that trusts both keys. Once all supported builds trust the new key, copy the current public value to the repository variable `INSPECTOR_DEMO_PREVIOUS_PUBLIC_KEY`. Switch the signing secret and current public key together between deployments. Keep the previous public key for 15 days after the last artifact signed with it, then remove it before the next rotation. Only the retention step uses the previous public key. An unknown signature stops the build. Never add a compromised key to the trusted keys.

The workflow checks the current main commit before joining the signed deployment queue, before signing, and before deployment. The queue serializes signing, building, and publishing separately from tag restores. To retry a signed deployment, run the full workflow on the current main commit. Rerunning only the failed build or deployment would reuse an earlier signature.

While signing is enabled, **Restore site from tag** stops before building or deploying a tag. To restore documentation, apply the desired documentation changes from the tag to main through a pull request. Keep the current publisher and reviewed packs so the Pages workflow can publish the feed alongside the restored docs.

Verify the deployed feed using the matching public key in the demo Inspector build.

## Renew the index weekly

Each index expires 14 days after its `issuedAt`. Every push to main re-signs it, and the Pages workflow also runs every Wednesday at 04:23 UTC so the index is re-signed even when main doesn't change. A scheduled run does nothing while signing is disabled. Change the schedule only together with the [index freshness contract](https://github.com/josh-wong/scalardb-inspector/blob/main/docs/_internal/rule-pack-format.md#index-freshness).

Inspector refuses an index issued before the last one it verified, or in the same second with different bytes. Before deployment, the build checks that the new index was issued after every earlier signed index it retains. If that check fails, the run stops and the live index stays in place.

GitHub notifies the person who last changed the schedule when a scheduled run fails. That person should keep failed-workflow notifications turned on in their GitHub settings. After a failure, run the full workflow on main and confirm that `issuedAt` advances, well before the live index expires. A scheduled run can also fail harmlessly when main advances before it starts. The push that moved main then publishes a newer index. GitHub can delay or skip scheduled runs, and it turns off schedules in a public repository after 60 days without activity. A missed run produces no notification, so check the live `issuedAt` if no deployment ran in the past week.
