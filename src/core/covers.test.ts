import { describe, expect, it } from "vitest";
import {
  COVERS,
  type Cover,
  coverFor,
  coverScore,
  IDENTITY_DRAWS,
  identityWithFreeCover,
} from "./covers.ts";
import {
  ANOTHER_SHOWING_FOREST,
  IDENTITY_SHOWING,
  inOrder,
  seededIdentities,
} from "./fixtures/identities.ts";
import { seededRandom } from "./fixtures/scripts.ts";
import { newProject, withProjectIdentities } from "./project-file.ts";

describe("coverFor", () => {
  it.each([
    {
      identity: "legacy:Salt Line",
      scores: [
        3491292783, 3007144925, 2904637740, 825912992, 2708419486, 856482158, 1533067442,
        1988509360,
      ],
      ofThree: "road",
      ofEight: "road",
    },
    {
      identity: "legacy:Солярис",
      scores: [
        3747933203, 622073203, 559702867, 1607397636, 3024778457, 3984293089, 1501439512,
        1144671240,
      ],
      ofThree: "road",
      ofEight: "mountain",
    },
    {
      identity: "0123456789abcdef0123456789abcdef",
      scores: [
        1533127694, 1209042777, 1390464862, 1055513437, 2317189316, 1515803333, 3564928011,
        936581612,
      ],
      ofThree: "road",
      ofEight: "fairground",
    },
    {
      identity: "ffffffffffffffffffffffffffffffff",
      scores: [
        754908201, 1949505545, 1544503315, 430696181, 3117061823, 1495963176, 3953589871,
        4052065842,
      ],
      ofThree: "lighthouse",
      ofEight: "forest",
    },
    {
      identity: "legacy:Tide Line",
      scores: [
        1893230579, 2963362705, 3430185538, 3262615243, 1838568319, 3233838186, 2023201490,
        2414231621,
      ],
      ofThree: "cinema",
      ofEight: "cinema",
    },
  ])("chooses the highest score for $identity", ({ identity, scores, ofThree, ofEight }) => {
    expect(COVERS.map((cover) => coverScore(cover, identity))).toEqual(scores);
    expect(coverFor(identity, COVERS.slice(0, 3))).toBe(ofThree);
    expect(coverFor(identity, COVERS)).toBe(ofEight);
  });

  it("hashes characters of three and four UTF-8 bytes", () => {
    const identity = "legacy:海 🌊";
    expect(COVERS.map((cover) => coverScore(cover, identity))).toEqual([
      2123692870, 2125766411, 414915445, 886200025, 4233433162, 3637200246, 1912747833, 418800739,
    ]);
    expect(coverFor(identity, COVERS)).toBe("bridge");
  });

  it("takes the earlier key on a tie", () => {
    const identity = "legacy:Salt Line";
    expect(coverScore("costarring", identity)).toBe(coverScore("liquid", identity));
    expect(coverFor(identity, ["costarring", "liquid"])).toBe("costarring");
    expect(coverFor(identity, ["liquid", "costarring"])).toBe("liquid");
  });

  it("gives an older project the cover of its folder", () => {
    const older = withProjectIdentities(newProject("Renamed", "First draft"), "Солярис");
    expect(coverFor(older.id as string, COVERS)).toBe("mountain");
  });

  it("moves only the projects that choose an appended cover", () => {
    const next = seededRandom(20261212);
    const identities = Array.from({ length: 900 }, () =>
      Array.from({ length: 32 }, () => Math.floor(next() * 16).toString(16)).join(""),
    );
    const grown = [...COVERS, "harbour"];
    const moved = identities.filter(
      (identity) => coverFor(identity, grown) !== coverFor(identity, COVERS),
    );
    expect(new Set(moved.map((identity) => coverFor(identity, grown)))).toEqual(
      new Set(["harbour"]),
    );
    expect(moved.length).toBeGreaterThan(50);
    expect(moved.length).toBeLessThan(150);
  });
});

describe("identityWithFreeCover", () => {
  const { road, cinema, bridge, forest } = IDENTITY_SHOWING;

  it("draws in these tests from identities that show the covers they are named for", () => {
    expect(COVERS.map((cover) => coverFor(IDENTITY_SHOWING[cover], COVERS))).toEqual(COVERS);
    expect(coverFor(ANOTHER_SHOWING_FOREST, COVERS)).toBe("forest");
  });

  it("takes the first identity drawn whose cover none shows, and draws no further", () => {
    const draw = inOrder(road, ANOTHER_SHOWING_FOREST, cinema, bridge);
    expect(identityWithFreeCover(draw, ["forest", "road", "forest"])).toBe(cinema);
    expect(draw()).toBe(bridge);
  });

  it.each<[string, readonly Cover[]]>([
    ["none shows", []],
    ["all eight show", COVERS],
  ])("takes its one draw while %s", (_, shown) => {
    expect(identityWithFreeCover(inOrder(forest), shown)).toBe(forest);
  });

  it("stops at its bound, where the last draw stands", () => {
    const next = seededIdentities(20261221);
    const drawn: string[] = [];
    const neverRoad = () => {
      let identity = next();
      while (coverFor(identity, COVERS) === "road") identity = next();
      drawn.push(identity);
      return identity;
    };
    const allButRoad = COVERS.filter((cover) => cover !== "road");
    expect(identityWithFreeCover(neverRoad, allButRoad)).toBe(drawn.at(-1));
    expect(drawn).toHaveLength(IDENTITY_DRAWS);
  });

  it("gives eight projects made in turn the eight covers, and a ninth its first draw", () => {
    const next = seededIdentities(20261221);
    const drawn: string[] = [];
    const draw = () => {
      const identity = next();
      drawn.push(identity);
      return identity;
    };
    const shown: Cover[] = [];
    for (let made = 0; made < 8; made++) {
      shown.push(coverFor(identityWithFreeCover(draw, shown), COVERS));
    }
    expect(new Set(shown)).toEqual(new Set(COVERS));
    const drawnForEight = drawn.length;
    const ninth = identityWithFreeCover(draw, shown);
    expect(drawn.slice(drawnForEight)).toEqual([ninth]);
  });
});
