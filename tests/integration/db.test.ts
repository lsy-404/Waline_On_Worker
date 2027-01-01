import { env } from "cloudflare:test";
import { loginAs } from "@tests/helpers/auth.js";
import { createUser } from "@tests/helpers/factories.js";
import { api, json } from "@tests/helpers/request.js";
import { resetDB } from "@tests/helpers/setup.js";
import { beforeEach, describe, expect, it } from "vitest";

type TestEnv = { DB: D1Database };

let db: D1Database;
let adminToken: string;

beforeEach(async () => {
	db = (env as unknown as TestEnv).DB;
	await resetDB(db);
	await createUser(db, {
		email: "admin@test.com",
		password: "pass",
		type: "administrator",
	});
	adminToken = await loginAs("admin@test.com", "pass");
});

describe("POST/PUT /api/db — Waline migration import", () => {
	it("preserves root comments and reply nesting when importing empty-string or remapped pid/rid", async () => {
		const rootRes = await json(
			await api.post("/api/db?table=Comment", {
				token: adminToken,
				body: {
					nick: "Alice",
					mail: "alice@test.com",
					comment: "Root comment",
					url: "/import-test",
					status: "approved",
					pid: "",
					rid: "",
				},
			}),
		);
		expect(rootRes.errno).toBe(0);
		const rootId = rootRes.data.objectId;

		const replyRes = await json(
			await api.post("/api/db?table=Comment", {
				token: adminToken,
				body: {
					nick: "Bob",
					mail: "bob@test.com",
					comment: "Reply comment",
					url: "/import-test",
					status: "approved",
					pid: "999",
					rid: "999",
				},
			}),
		);
		expect(replyRes.errno).toBe(0);
		const replyId = replyRes.data.objectId;

		// Remap pid/rid via PUT (matching @waline/admin migration flow)
		const putRes = await json(
			await api.put(`/api/db?table=Comment&objectId=${replyId}`, {
				token: adminToken,
				body: { pid: rootId, rid: rootId },
			}),
		);
		expect(putRes.errno).toBe(0);

		const listBody = await json(
			await api.get("/api/comment", { params: { path: "/import-test" } }),
		);
		expect(listBody.errno).toBe(0);
		expect(listBody.data.count).toBe(1);
		expect(listBody.data.data).toHaveLength(1);
		expect(listBody.data.data[0].comment).toBe("Root comment");
		expect(listBody.data.data[0].children).toHaveLength(1);
		expect(listBody.data.data[0].children[0].comment).toBe("Reply comment");
	});

	it("allows clearing pid/rid to null via PUT /api/db", async () => {
		const c1 = await json(
			await api.post("/api/db?table=Comment", {
				token: adminToken,
				body: {
					nick: "Alice",
					comment: "Standalone",
					url: "/clear-test",
					status: "approved",
					pid: "999",
					rid: "999",
				},
			}),
		);
		const putRes = await json(
			await api.put(`/api/db?table=Comment&objectId=${c1.data.objectId}`, {
				token: adminToken,
				body: { pid: null, rid: null },
			}),
		);
		expect(putRes.errno).toBe(0);

		const listBody = await json(
			await api.get("/api/comment", { params: { path: "/clear-test" } }),
		);
		expect(listBody.data.count).toBe(1);
		expect(listBody.data.data).toHaveLength(1);
	});

	it("upserts Users on duplicate email instead of failing with 500", async () => {
		const res = await api.post("/api/db?table=Users", {
			token: adminToken,
			body: {
				display_name: "Imported Admin",
				email: "admin@test.com",
				password: "pass",
				type: "administrator",
			},
		});
		expect(res.status).toBe(200);
		const body = await json(res);
		expect(body.errno).toBe(0);
		expect(body.data.objectId).toBeTruthy();
	});

	it("upserts Counter on duplicate url instead of failing with 500", async () => {
		const first = await api.post("/api/db?table=Counter", {
			token: adminToken,
			body: { url: "/dup-post", time: 5 },
		});
		expect(first.status).toBe(200);

		const second = await api.post("/api/db?table=Counter", {
			token: adminToken,
			body: { url: "/dup-post", time: 12 },
		});
		expect(second.status).toBe(200);
		const body = await json(second);
		expect(body.errno).toBe(0);
		expect(body.data.objectId).toBeTruthy();
	});
});
