#!/bin/sh
# 체험판을 $1 폴더에 만든다
set -e; cd "$(dirname "$0")/.."; mkdir -p "$1"; cp -r public/. "$1"; cp demo/demo.js "$1"
python3 - "$1/index.html" <<'P'
import sys
p=sys.argv[1]; s=open(p).read()
s=s.replace('<!--demo-->','<p id="demoNote">체험판이에요. 사람과 위치는 가상이에요.</p>\n<style>#demoNote{position:fixed;z-index:3;top:66px;right:16px;font-size:13px;color:#dcebd9;text-shadow:0 0 5px #000}</style>\n<script src="demo.js"></script>')
s=s.replace('<title>대신콜</title>','<title>대신콜 체험판</title>\n<meta name="claude:search" content="고등학교 멘토 멘티 콜 서비스의 체험판. 멘토를 골라 교실로 부르고, 초록과 검정의 캠퍼스 지도에서 오는 위치를 본 뒤 도움 기록을 읽고 별점을 준다. 택시 호출 앱과 비슷하다. 사람과 위치는 모두 가상이다.">')
open(p,'w').write(s)
P
