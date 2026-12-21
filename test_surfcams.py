import unittest

import surfcams

SPOT = {"id": "test", "facing": 260}


class SurfModelTests(unittest.TestCase):
    def test_head_on_swell_beats_angled_swell_and_blocked_swell_is_zero(self):
        head_on = surfcams.breaking_height_ft(4, 14, 260, SPOT)
        angled = surfcams.breaking_height_ft(4, 14, 200, SPOT)
        self.assertGreater(head_on, angled)
        self.assertGreater(angled, 0)
        self.assertEqual(surfcams.breaking_height_ft(4, 14, 80, SPOT), 0)  # from behind the beach

    def test_custom_window_shadows_swell(self):
        sheltered = {"facing": 215, "window": [150, 255]}
        self.assertEqual(surfcams.breaking_height_ft(4, 12, 285, sheltered), 0)
        self.assertGreater(surfcams.breaking_height_ft(4, 12, 200, sheltered), 0)

    def test_wind_relation_uses_beach_facing(self):
        self.assertEqual(surfcams.wind_relation(80, 10, SPOT), "offshore")
        self.assertEqual(surfcams.wind_relation(260, 10, SPOT), "onshore")
        self.assertEqual(surfcams.wind_relation(350, 10, SPOT), "cross-shore")
        self.assertEqual(surfcams.wind_relation(260, 3, SPOT), "glassy")

    def test_offshore_rates_higher_than_onshore(self):
        good = surfcams.rate(5, 14, "offshore", 8)
        bad = surfcams.rate(5, 14, "onshore", 18)
        self.assertGreater(good, bad)
        self.assertEqual(surfcams.rate(0.5, 14, "offshore", 8), 0)

    def test_surf_range(self):
        self.assertEqual(surfcams.surf_range(0.2), (0, 1))
        lo, hi = surfcams.surf_range(4.0)
        self.assertLessEqual(lo, 4)
        self.assertGreaterEqual(hi, 4)
        self.assertGreater(hi, lo)


class BuoyParseTests(unittest.TestCase):
    SAMPLE = (
        "#YY  MM DD hh mm WDIR WSPD GST  WVHT   DPD   APD MWD   PRES  ATMP  WTMP  DEWP  VIS PTDY  TIDE\n"
        "#yr  mo dy hr mn degT m/s  m/s     m   sec   sec degT   hPa  degC  degC  degC  nmi  hPa    ft\n"
        "2026 12 21 20 56  MM   MM   MM   2.5     8   6.0 295     MM    MM  21.2    MM   MM   MM    MM\n"
        "2026 12 21 20 26 300  5.0   MM   2.0     9   6.1 290     MM    MM  21.0    MM   MM   MM    MM\n"
        "2026 12 20 10 26  MM   MM   MM   1.0    12   7.0 270     MM    MM  20.0    MM   MM   MM    MM\n"
    )

    def test_parses_units_and_drops_rows_older_than_window(self):
        rows = surfcams.parse_ndbc(self.SAMPLE, hours=24)
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["wave_height"], 8.2)  # 2.5 m -> ft
        self.assertEqual(rows[0]["water_temp"], 70.2)  # 21.2 C -> F
        self.assertIsNone(rows[0]["wind_speed"])
        self.assertEqual(rows[1]["wind_speed"], 11.2)  # 5 m/s -> mph


if __name__ == "__main__":
    unittest.main()
