from __future__ import annotations

from pathlib import Path
import pytest

from app.judge.languages import build_execution_command, compile_source
from app.judge.sandbox import run_in_sandbox


@pytest.mark.parametrize(
    ("lang", "filename", "code"),
    [
        (
            "c",
            "sum.c",
            '#include <stdio.h>\nint main(){ long long a,b; scanf("%lld %lld",&a,&b); printf("%lld\\n",a+b); return 0; }\n',
        ),
        (
            "cpp",
            "sum.cpp",
            '#include <iostream>\nusing namespace std;\nint main(){ long long a,b; cin>>a>>b; cout<<a+b<<"\\n"; }\n',
        ),
        (
            "python3",
            "sum.py",
            "a, b = map(int, input().split())\nprint(a + b)\n",
        ),
        (
            "pascal",
            "sum.pas",
            "program SumAB;\nvar a, b: int64;\nbegin\n  readln(a, b);\n  writeln(a + b);\nend.\n",
        ),
        (
            "java",
            "Main.java",
            "import java.util.*;\npublic class Main {\n  public static void main(String[] args){\n    Scanner sc = new Scanner(System.in);\n    System.out.println(sc.nextLong() + sc.nextLong());\n  }\n}\n",
        ),
    ],
)
def test_five_priority_languages_compile_and_run_in_sandbox(
    tmp_path: Path, lang: str, filename: str, code: str
) -> None:
    src = tmp_path / filename
    src.write_text(code, encoding="utf-8")
    build_dir = tmp_path / "build"

    comp = compile_source(source_path=src, language_code=lang, lang_cfg=None, build_dir=build_dir)
    assert comp.success, f"Compile failed for {lang}: {comp.output}"

    inp = tmp_path / "in.txt"
    inp.write_text("123456789012 876543210988\n", encoding="utf-8")
    out = tmp_path / "out.txt"
    err = tmp_path / "err.txt"

    cmd, enforce_as = build_execution_command(
        language_code=lang,
        compile_res=comp,
        lang_cfg=None,
        memory_limit_mb=256,
    )
    res = run_in_sandbox(
        cmd=cmd,
        workdir=build_dir,
        stdin_path=inp,
        stdout_path=out,
        stderr_path=err,
        time_limit_ms=3000,
        memory_limit_mb=512 if lang == "java" else 256,
        enforce_as_limit=enforce_as,
    )
    assert res.status == "OK", f"Run failed for {lang}: {res}"
    assert res.stdout_preview.strip() == "1000000000000"
