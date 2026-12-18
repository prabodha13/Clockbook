import pytest
from fastapi import HTTPException
import quick_switch_updates as updates


def release(version, **kw):
    return dict(tag_name=f"quick-switch-v{version}", draft=False, prerelease=False,
                assets=[dict(name="ClockBookQuickSwitchSetup.exe", id=10, size=100, state="uploaded"),
                        dict(name="quick-switch-update.json", id=11, size=200, state="uploaded")]) | kw


def test_latest_stable_complete_release():
    assert updates._select_release([release("1.1.9"), release("1.1.10"), release("1.1.50", draft=True),
                                    release("1.1.51", prerelease=True), release("1.1.52", assets=[])]) == ((1, 1, 10), 11, 10, 100)


def test_no_unsigned_artifact_or_invalid_size():
    with pytest.raises(HTTPException) as err:
        updates._select_release([release("1.1.1", assets=[dict(name="ClockBookQuickSwitchSetup.exe", id=10, size=100, state="uploaded")])])
    assert err.value.status_code == 404
    large = release("1.1.1")
    large["assets"][0]["size"] = updates.MAX_INSTALLER + 1
    with pytest.raises(HTTPException):
        updates._select_release([large])


def test_only_expected_https_assets():
    assert updates._safe_redirect("https://release-assets.githubusercontent.com/path?token=opaque")
    for url in ["http://release-assets.githubusercontent.com/a", "https://release-assets.githubusercontent.com.evil.invalid/a",
                "https://user@release-assets.githubusercontent.com/a", "https://objects.githubusercontent.com:8080/a",
                "http://localhost:1234", "https://evil.invalid/a"]:
        assert not updates._safe_redirect(url)


def test_version_specific_download_rejects_changed_release(monkeypatch):
    monkeypatch.setattr(updates, "_release", lambda: ("owner/repo", {}, ((1,1,3),11,10,100)))
    with pytest.raises(HTTPException) as err:
        updates.installer_response("1.1.2")
    assert err.value.status_code == 404
    assert updates.installer_response("1.1.3", head=True).headers["content-length"] == "100"
