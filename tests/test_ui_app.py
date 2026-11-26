"""
End-to-end UI tests for the simplified 4-page Student Success Predictor app.
Verifies zero uncaught exceptions across Home, Explore Students,
Understand Student Patterns, and Predict a Student.
"""

from __future__ import annotations

from pathlib import Path

from streamlit.testing.v1 import AppTest

APP_FILE = str(Path(__file__).resolve().parent.parent / "app.py")


def test_simplified_four_page_flow() -> None:
    at = AppTest.from_file(APP_FILE, default_timeout=30)
    at.run()
    assert not at.exception, f"Home raised exception: {at.exception}"

    # 1. Home page: check title and click "Start Prediction" button
    assert any("Student Success Predictor" in md.value for md in at.markdown)
    start_btns = [b for b in at.main.button if "Start Prediction" in b.label]
    assert len(start_btns) == 1
    start_btns[0].click().run()
    assert not at.exception

    # Should now be on Predict a Student!
    assert at.sidebar.radio[0].value == "Predict a Student"

    # 2. Explore Students page: test search and outcome filter
    at.sidebar.radio[0].set_value("Explore Students").run()
    assert not at.exception, f"Explore Students raised exception: {at.exception}"
    at.main.selectbox[0].set_value("Failed").run()
    assert not at.exception
    at.main.text_input[0].set_value("GP").run()
    assert not at.exception

    # 3. Understand Student Patterns page: renders 3 charts cleanly
    at.sidebar.radio[0].set_value("Understand Student Patterns").run()
    assert not at.exception, f"Understand Student Patterns raised exception: {at.exception}"

    # 4. Predict a Student page: submit default student and verify result + reasons + disclaimer
    at.sidebar.radio[0].set_value("Predict a Student").run()
    assert not at.exception, f"Predict a Student raised exception: {at.exception}"
    predict_btns = [b for b in at.main.button if "Predict Student Outcome" in b.label]
    assert len(predict_btns) == 1
    predict_btns[0].click().run()
    assert not at.exception
    assert any("Estimated probability of passing:" in md.value for md in at.markdown)
    assert any("Estimated probability of failing:" in md.value for md in at.markdown)
    assert any("30% threshold" in cap.value for cap in at.caption)
    assert any("estimate based on patterns" in info.value for info in at.info)

    # 5. Predict an at-risk student profile (e.g., 2 previous failures, 15 absences)
    for num_input in at.main.number_input:
        if num_input.label == "Previous Failed Classes":
            num_input.set_value(2)
        elif num_input.label == "Number of School Absences":
            num_input.set_value(15)
    predict_btns = [b for b in at.main.button if "Predict Student Outcome" in b.label]
    predict_btns[0].click().run()
    assert not at.exception
    assert any("Prediction: At Risk of Failing" in md.value for md in at.markdown)
